import { prisma } from "@/lib/db";
import { saldoCuenta, ventasPorRecibir, claveVenta, extracto, type TipoCuenta, type CategoriaMov, type TipoMov } from "./tesoreria";

// Consultas de Tesorería. La lógica de saldos y validaciones está en ./tesoreria (pura).

export const dia = (d: Date) => d.toISOString().slice(0, 10);
/** Inicio del día en Bogotá (UTC−5) como instante, para comparar con columnas timestamp. */
const inicioDiaBogota = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T00:00:00-05:00`);

export interface CuentaConSaldo {
  id: string; nombre: string; tipo: TipoCuenta; entidad: string | null; numero: string | null;
  saldoInicial: number; fechaInicial: string; fondoFijo: number | null; observaciones: string | null;
  orden: number; activo: boolean; saldo: number; medios: string[];
}

export async function cuentasConSaldo(soloActivas = false): Promise<CuentaConSaldo[]> {
  const [cuentas, sumas] = await Promise.all([
    prisma.cuentaTesoreria.findMany({
      where: soloActivas ? { activo: true } : {},
      orderBy: [{ activo: "desc" }, { orden: "asc" }, { nombre: "asc" }],
      include: { medios_pago: { where: { activo: true }, select: { nombre: true } } },
    }),
    prisma.movimientoTesoreria.groupBy({ by: ["cuenta_id", "tipo"], where: { anulado: false }, _sum: { valor: true } }),
  ]);
  return cuentas.map((c) => {
    const fi = dia(c.fecha_inicial);
    const movs = sumas.filter((s) => s.cuenta_id === c.id).map((s) => ({ tipo: s.tipo, valor: s._sum.valor ?? 0, fecha: fi }));
    return {
      id: c.id, nombre: c.nombre, tipo: c.tipo, entidad: c.entidad, numero: c.numero, saldoInicial: c.saldo_inicial,
      fechaInicial: fi, fondoFijo: c.fondo_fijo, observaciones: c.observaciones, orden: c.orden, activo: c.activo,
      saldo: saldoCuenta(c.saldo_inicial, fi, movs), medios: c.medios_pago.map((m) => m.nombre),
    };
  });
}

export interface FilaExtracto {
  id: string; fecha: string; tipo: TipoMov; categoria: CategoriaMov; valor: number; concepto: string;
  tercero: string | null; referencia: string | null; trasladoId: string | null; anulado: boolean;
  motivoAnulacion: string | null; creadoPor: string; creadoEn: string; saldo: number;
}

/** Extracto de una cuenta en un mes (YYYY-MM): saldo anterior, movimientos con saldo corrido y saldo final. */
export async function extractoCuenta(cuentaId: string, mes: string) {
  const c = await prisma.cuentaTesoreria.findUnique({ where: { id: cuentaId } });
  if (!c) return null;
  const [a, m] = mes.split("-").map(Number);
  const desde = new Date(Date.UTC(a, m - 1, 1));
  const hasta = new Date(Date.UTC(a, m, 1));
  const fi = dia(c.fecha_inicial);
  const [antes, movs] = await Promise.all([
    prisma.movimientoTesoreria.groupBy({ by: ["tipo"], where: { cuenta_id: cuentaId, anulado: false, fecha: { lt: desde } }, _sum: { valor: true } }),
    prisma.movimientoTesoreria.findMany({ where: { cuenta_id: cuentaId, fecha: { gte: desde, lt: hasta } }, orderBy: [{ fecha: "asc" }, { creado_en: "asc" }] }),
  ]);
  // Saldo con que arranca el mes: el inicial (si la cuenta ya existía a fin de mes) + lo de meses anteriores.
  const saldoAnterior = fi < dia(hasta)
    ? saldoCuenta(c.saldo_inicial, fi, antes.map((x) => ({ tipo: x.tipo, valor: x._sum.valor ?? 0, fecha: fi })))
    : 0;
  const ids = [...new Set(movs.map((x) => x.creado_por).filter((x): x is string => !!x))];
  const usuarios = new Map((await prisma.usuario.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true } })).map((u) => [u.id, u.nombre]));
  const filas = extracto(saldoAnterior, movs.map((x) => ({
    id: x.id, fecha: dia(x.fecha), tipo: x.tipo, categoria: x.categoria, valor: x.valor, concepto: x.concepto,
    tercero: x.tercero, referencia: x.referencia, trasladoId: x.traslado_id, anulado: x.anulado,
    motivoAnulacion: x.motivo_anulacion, creadoPor: usuarios.get(x.creado_por ?? "") ?? "—", creadoEn: x.creado_en.toISOString(),
  })));
  const vivos = filas.filter((f) => !f.anulado);
  return {
    saldoAnterior,
    filas: filas as FilaExtracto[],
    ingresos: vivos.filter((f) => f.tipo === "ingreso").reduce((t, f) => t + f.valor, 0),
    egresos: vivos.filter((f) => f.tipo === "egreso").reduce((t, f) => t + f.valor, 0),
    saldoFinal: filas.length ? filas[filas.length - 1].saldo : saldoAnterior,
    // El saldo inicial cae dentro de este mes: se muestra aparte.
    abreEnEsteMes: fi >= dia(desde) && fi < dia(hasta),
  };
}

export interface RecaudoPendiente { id: string; fecha: string; caja: string; numero: number | null; tercero: string | null; concepto: string; monto: number }

/** Recaudos de taquilla (egresos de caja de clase recaudo) que todavía no se reciben en tesorería. */
export async function recaudosPorRecibir(): Promise<RecaudoPendiente[]> {
  const primera = await prisma.cuentaTesoreria.findFirst({ where: { activo: true, tipo: "caja_general" }, orderBy: { fecha_inicial: "asc" } });
  if (!primera) return [];
  const [movs, recibidos] = await Promise.all([
    prisma.movimientoCaja.findMany({
      where: { tipo: "egreso", clase_egreso: "recaudo", creado_en: { gte: inicioDiaBogota(dia(primera.fecha_inicial)) }, turno: { caja: { es_prueba: false } } },
      select: { id: true, creado_en: true, numero: true, tercero: true, concepto: true, monto: true, turno: { select: { caja: { select: { nombre: true } } } } },
      orderBy: { creado_en: "asc" },
    }),
    prisma.movimientoTesoreria.findMany({ where: { anulado: false, movimiento_caja_id: { not: null } }, select: { movimiento_caja_id: true } }),
  ]);
  const ya = new Set(recibidos.map((r) => r.movimiento_caja_id));
  return movs.filter((m) => !ya.has(m.id)).map((m) => ({
    id: m.id, fecha: new Date(m.creado_en.getTime() - 5 * 3600_000).toISOString().slice(0, 10), caja: m.turno.caja.nombre,
    numero: m.numero, tercero: m.tercero, concepto: m.concepto, monto: m.monto,
  }));
}

export interface VentaPendiente { medioId: string; medio: string; cuentaId: string; cuenta: string; dia: string; vendido: number; n: number }

/** Ventas de taquilla con tarjeta, transferencia, Nequi… por día, que todavía no se reciben en su cuenta. */
export async function ventasElectronicasPorRecibir(): Promise<VentaPendiente[]> {
  const medios = await prisma.medioPago.findMany({
    where: { es_efectivo: false, afecta_recaudo: true, cuenta_tesoreria_id: { not: null }, cuenta_tesoreria: { activo: true } },
    select: { id: true, nombre: true, cuenta_tesoreria: { select: { id: true, nombre: true, fecha_inicial: true } } },
  });
  if (!medios.length) return [];
  const desde = medios.map((m) => dia(m.cuenta_tesoreria!.fecha_inicial)).sort()[0];
  const [filas, recibidos] = await Promise.all([
    prisma.$queryRaw<{ medio: string; dia: string; monto: number; n: number }[]>`
      SELECT vp.medio_pago_id AS medio,
             to_char((v.creado_en AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS dia,
             SUM(vp.monto)::int AS monto, COUNT(*)::int AS n
      FROM venta_pagos vp
      JOIN ventas v ON v.id = vp.venta_id
      JOIN turnos_caja t ON t.id = v.turno_id
      JOIN cajas c ON c.id = t.caja_id
      WHERE v.estado = 'completada' AND c.es_prueba = false
        AND vp.medio_pago_id = ANY(${medios.map((m) => m.id)})
        AND v.creado_en >= ${inicioDiaBogota(desde)}
      GROUP BY 1, 2`,
    prisma.movimientoTesoreria.findMany({
      where: { anulado: false, categoria: "venta_electronica", dia_venta: { not: null } },
      select: { medio_pago_id: true, dia_venta: true },
    }),
  ]);
  const ya = new Set(recibidos.map((r) => claveVenta(r.medio_pago_id ?? "", dia(r.dia_venta!))));
  const porId = new Map(medios.map((m) => [m.id, m]));
  return ventasPorRecibir(filas.map((f) => ({ medioId: f.medio, dia: f.dia, monto: f.monto, n: f.n })), ya)
    .filter((v) => v.dia >= dia(porId.get(v.medioId)!.cuenta_tesoreria!.fecha_inicial))
    .map((v) => {
      const m = porId.get(v.medioId)!;
      return { ...v, medio: m.nombre, cuentaId: m.cuenta_tesoreria!.id, cuenta: m.cuenta_tesoreria!.nombre };
    });
}
