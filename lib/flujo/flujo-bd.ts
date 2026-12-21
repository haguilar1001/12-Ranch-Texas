import { prisma } from "@/lib/db";
import { semanasDelMes, semanasProyeccion, agrupar, proyectar, type Item } from "./flujo";
import { facturasPorPagar } from "@/lib/cxp/cxp-bd";
import { cuentasCobrar } from "@/lib/cxc/cxc-bd";
import { cuotasPendientes } from "@/lib/cxc/cxc";

// Consultas del flujo de caja. La lógica está en ./flujo (pura).

const dia = (d: Date) => d.toISOString().slice(0, 10);
const diaBogota = (d: Date) => new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
const inicioBogota = (f: string) => new Date(`${f}T00:00:00-05:00`);

async function grupoDeRubro(): Promise<(id: string) => string> {
  const rs = await prisma.rubroGasto.findMany({ select: { id: true, nombre: true, padre_id: true } });
  const m = new Map(rs.map((r) => [r.id, r]));
  return (id: string) => {
    let r = m.get(id);
    while (r?.padre_id && m.get(r.padre_id)) r = m.get(r.padre_id);
    return r?.nombre ?? "SIN RUBRO";
  };
}

/**
 * Entradas de taquilla por día y medio, sin crédito (entra cuando paguen) y sin el PREPAGADO de los bonos
 * empresariales (ya entró como abono de la empresa). Pura, para probarla.
 */
export function entradasTaquilla(
  taquilla: { dia: string; medio: string; codigo: string; monto: number }[],
  bonosPrepagados: { dia: string; monto: number }[],
): Item[] {
  const apartar = new Map(bonosPrepagados.map((b) => [b.dia, b.monto]));
  return taquilla
    .filter((t) => t.codigo !== "por_cobrar")
    .map((t) => ({ fecha: t.dia, concepto: `Taquilla · ${t.medio}`, valor: t.codigo === "prepagado" ? t.monto - (apartar.get(t.dia) ?? 0) : t.monto }))
    .filter((t) => t.valor !== 0);
}

/** Entradas y salidas reales entre dos fechas (inclusive), como movimientos sueltos. */
export async function movimientosReales(desde: string, hasta: string): Promise<{ entradas: Item[]; salidas: Item[] }> {
  const ini = inicioBogota(desde), fin = inicioBogota(hasta);
  fin.setUTCDate(fin.getUTCDate() + 1);
  const [taquilla, bonosPrepagados, otras, abonos, pagos, sinPago, caja, grupo] = await Promise.all([
    prisma.$queryRaw<{ dia: string; medio: string; codigo: string; monto: number }[]>`
      SELECT to_char((v.creado_en AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS dia, m.nombre AS medio, m.codigo AS codigo, SUM(vp.monto)::int AS monto
      FROM venta_pagos vp JOIN ventas v ON v.id = vp.venta_id JOIN medios_pago m ON m.id = vp.medio_pago_id
      JOIN turnos_caja t ON t.id = v.turno_id JOIN cajas c ON c.id = t.caja_id
      WHERE v.estado = 'completada' AND c.es_prueba = false AND v.creado_en >= ${ini} AND v.creado_en < ${fin}
      GROUP BY 1, 2, 3`,
    // Bonos empresariales redimidos con PREPAGADO: esa plata ya entró cuando la empresa pagó la entrega
    // (abono a su cuenta por cobrar, que ya está en "Pagos de clientes"). Contarla otra vez en taquilla
    // la duplicaría. Por venta se aparta lo menor entre el PREPAGADO y el valor de sus líneas de bono.
    // Página Web y los bonos viejos NO se apartan: su plata no se registra en ningún otro lado del flujo.
    prisma.$queryRaw<{ dia: string; monto: number }[]>`
      SELECT x.dia, SUM(LEAST(x.pre, x.bono))::int AS monto FROM (
        SELECT to_char((v.creado_en AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS dia,
          (SELECT COALESCE(SUM(vp.monto), 0) FROM venta_pagos vp JOIN medios_pago m ON m.id = vp.medio_pago_id WHERE vp.venta_id = v.id AND m.codigo = 'prepagado') AS pre,
          (SELECT COALESCE(SUM(d.valor_cobrado * d.cantidad), 0) FROM venta_detalle d JOIN tipos_visitante tv ON tv.id = d.tipo_visitante_id WHERE d.venta_id = v.id AND tv.codigo = 'bono_empresarial') AS bono
        FROM ventas v JOIN turnos_caja t ON t.id = v.turno_id JOIN cajas c ON c.id = t.caja_id
        WHERE v.estado = 'completada' AND c.es_prueba = false AND v.creado_en >= ${ini} AND v.creado_en < ${fin}
          AND EXISTS (SELECT 1 FROM venta_detalle d JOIN tipos_visitante tv ON tv.id = d.tipo_visitante_id WHERE d.venta_id = v.id AND tv.codigo = 'bono_empresarial')
      ) x GROUP BY 1`,
    // Las que van por cartera (arriendos, cuentas de cobro) entran cuando el cliente paga.
    prisma.ventaOtra.findMany({ where: { estado: "activa", cuenta_cobrar: null, fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) } }, select: { fecha: true, linea: true, valor: true } }),
    prisma.abonoCliente.findMany({ where: { anulado: false, fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) } }, select: { fecha: true, valor: true } }),
    prisma.pagoProveedor.findMany({ where: { anulado: false, fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) } }, select: { fecha: true, valor: true, gasto: { select: { rubro_gasto_id: true } } } }),
    // Gastos pagados sin pago registrado (los de antes de tesorería): se toman en su fecha.
    prisma.gasto.findMany({ where: { estado: "pagado", pagos: { none: {} }, fecha_gasto: { gte: ini, lt: fin } }, select: { fecha_gasto: true, total: true, rubro_gasto_id: true } }),
    prisma.movimientoCaja.findMany({ where: { tipo: "egreso", clase_egreso: { in: ["gasto", "devolucion"] }, creado_en: { gte: ini, lt: fin }, turno: { caja: { es_prueba: false } } }, select: { creado_en: true, monto: true, clase_egreso: true, rubro_gasto_id: true } }),
    grupoDeRubro(),
  ]);
  const entradas: Item[] = [
    ...entradasTaquilla(taquilla, bonosPrepagados),
    ...otras.map((o) => ({ fecha: dia(o.fecha), concepto: `Fuera de taquilla · ${o.linea}`, valor: o.valor })),
    ...abonos.map((a) => ({ fecha: dia(a.fecha), concepto: "Pagos de clientes (cartera)", valor: a.valor })),
  ];
  const salidas: Item[] = [
    ...pagos.map((p) => ({ fecha: dia(p.fecha), concepto: grupo(p.gasto.rubro_gasto_id), valor: p.valor })),
    ...sinPago.map((g) => ({ fecha: diaBogota(g.fecha_gasto), concepto: grupo(g.rubro_gasto_id), valor: g.total })),
    ...caja.map((c) => ({ fecha: diaBogota(c.creado_en), concepto: c.clase_egreso === "devolucion" ? "Devoluciones a clientes" : grupo(c.rubro_gasto_id ?? ""), valor: c.monto })),
  ];
  return { entradas, salidas };
}

/** Saldo de las cuentas de tesorería al empezar un día (null si no hay cuentas que existan ese día). */
export async function saldoTesoreriaAl(fecha: string): Promise<number | null> {
  const cuentas = await prisma.cuentaTesoreria.findMany({ where: { activo: true, fecha_inicial: { lte: new Date(`${fecha}T00:00:00Z`) } }, select: { id: true, saldo_inicial: true } });
  if (!cuentas.length) return null;
  const movs = await prisma.movimientoTesoreria.groupBy({ by: ["tipo"], where: { anulado: false, cuenta_id: { in: cuentas.map((c) => c.id) }, fecha: { lt: new Date(`${fecha}T00:00:00Z`) } }, _sum: { valor: true } });
  return cuentas.reduce((t, c) => t + c.saldo_inicial, 0) + movs.reduce((t, m) => t + (m.tipo === "ingreso" ? 1 : -1) * (m._sum.valor ?? 0), 0);
}

export async function flujoDelMes(mes: string) {
  const semanas = semanasDelMes(mes);
  const desde = semanas[0].desde, hasta = semanas.at(-1)!.hasta;
  const sig = new Date(`${hasta}T00:00:00Z`); sig.setUTCDate(sig.getUTCDate() + 1);
  const [{ entradas, salidas }, saldoIni, saldoFin, credito] = await Promise.all([
    movimientosReales(desde, hasta), saldoTesoreriaAl(desde), saldoTesoreriaAl(dia(sig)),
    prisma.$queryRaw<{ monto: number }[]>`
      SELECT COALESCE(SUM(vp.monto), 0)::int AS monto FROM venta_pagos vp JOIN ventas v ON v.id = vp.venta_id JOIN medios_pago m ON m.id = vp.medio_pago_id
      WHERE m.codigo = 'por_cobrar' AND v.estado = 'completada' AND v.creado_en >= ${inicioBogota(desde)} AND v.creado_en < ${inicioBogota(dia(sig))}`,
  ]);
  return { semanas, entradas: agrupar(entradas, semanas), salidas: agrupar(salidas, semanas), saldoIni, saldoFin, ventasACredito: credito[0]?.monto ?? 0 };
}

/** Proyección de las próximas semanas: lo que nos deben (cartera y arriendos) contra lo que debemos (facturas y extras). */
export async function proyeccion(hoy: string, n = 8) {
  const semanas = semanasProyeccion(hoy, n);
  const horizonte = semanas.at(-1)!.hasta;
  const [cxc, cxp, contratos, saldoHoy] = await Promise.all([
    cuentasCobrar(hoy, { soloPendientes: true }),
    facturasPorPagar(hoy),
    prisma.contratoArriendo.findMany({ where: { activo: true }, include: { cuentas: { select: { periodo: true } }, cliente: { select: { plazo_dias: true } } } }),
    saldoTesoreriaAl(hoy),
  ]);
  const entradas: Item[] = cxc.map((c) => ({ fecha: c.vence, concepto: c.origen === "arriendo" ? "Arriendos por cobrar" : "Cartera por cobrar", valor: c.saldo }));
  // Cuotas de arriendo que se generarán en el horizonte (aún no tienen cuenta de cobro).
  for (const c of contratos) {
    const ya = new Set(c.cuentas.map((x) => x.periodo ?? ""));
    for (const p of cuotasPendientes({ desde: dia(c.desde), hasta: c.hasta ? dia(c.hasta) : null, diaCobro: c.dia_cobro, activo: c.activo }, horizonte, ya)) {
      const vence = new Date(`${p.fecha}T00:00:00Z`); vence.setUTCDate(vence.getUTCDate() + c.cliente.plazo_dias);
      if (p.fecha > hoy) entradas.push({ fecha: dia(vence) <= horizonte ? dia(vence) : p.fecha, concepto: "Arriendos por cobrar", valor: c.cuota });
    }
  }
  const salidas: Item[] = cxp.map((f) => ({ fecha: f.programada ?? f.vence, concepto: /^EXTRAS SEMANA/.test(f.descripcion) ? "Extras por pagar" : "Facturas por pagar", valor: f.saldo }));
  return { semanas, entradas: proyectar(entradas, semanas), salidas: proyectar(salidas, semanas), saldoHoy };
}
