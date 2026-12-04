import { prisma, type Tx } from "@/lib/db";
import { diasSemana, sumarDias, type Beneficiario } from "@/lib/extras/extras";
import { resumirSemana, RUBRO_JORNALES, type UnidadJornal } from "./jornales";

// Consultas de jornales. La lógica está en ./jornales (pura).

export const dia = (d: Date) => d.toISOString().slice(0, 10);
export const aFecha = (f: string) => new Date(`${f}T00:00:00Z`);

export interface JornalVista { id: string; fecha: string; empleadoId: string; nombre: string; documento: string | null; valor: number; descripcion: string; unidad: string; liquidado: boolean }
export interface Jornalero {
  id: string; nombre: string; documento: string | null; efectivo: boolean; bancoCodigo: number | null; numeroCuenta: string | null; tipoTransaccion: number | null;
  telefono: string | null; activo: boolean; vinculo: string; ultimoValor: number | null; ultimaUnidad: string | null; faltan: string[];
}

/** Lo que le falta para poder pagarle: en efectivo solo la cédula; por banco, también banco y cuenta. */
const faltantes = (e: { documento: string | null; pago_efectivo: boolean; banco_codigo: number | null; numero_cuenta: string | null }) =>
  [!e.documento && "cédula", !e.pago_efectivo && !e.banco_codigo && "banco", !e.pago_efectivo && !e.numero_cuenta && "cuenta"].filter((x): x is string => !!x);

/** Id del rubro de mantenimiento de la unidad (lo crea si no existe). */
export async function rubroJornales(tx: Tx, unidad: UnidadJornal, usuarioId: string): Promise<string> {
  const [g, r] = RUBRO_JORNALES[unidad];
  let grupo = await tx.rubroGasto.findFirst({ where: { nombre: { equals: g, mode: "insensitive" }, padre_id: null } });
  if (!grupo) grupo = await tx.rubroGasto.create({ data: { nombre: g, nivel: "grupo", creado_por: usuarioId } });
  const rubro = await tx.rubroGasto.findFirst({ where: { nombre: { equals: r, mode: "insensitive" }, padre_id: grupo.id } });
  return rubro?.id ?? (await tx.rubroGasto.create({ data: { nombre: r, nivel: "rubro", padre_id: grupo.id, creado_por: usuarioId } })).id;
}

const conEmpleado = { empleado: { select: { nombre: true, documento: true } } } as const;

export async function semanaJornales(lunes: string) {
  const dias = diasSemana(lunes);
  const domingo = sumarDias(lunes, 6);
  const [js, liq] = await Promise.all([
    prisma.jornal.findMany({ where: { anulado: false, fecha: { gte: aFecha(lunes), lte: aFecha(domingo) } }, include: conEmpleado, orderBy: [{ fecha: "asc" }, { creado_en: "asc" }] }),
    prisma.liquidacionJornales.findFirst({
      where: { desde: aFecha(lunes), estado: { not: "anulada" } },
      include: { gastos: { where: { estado: { not: "anulado" } }, include: { pagos: { where: { anulado: false }, include: { cuenta: { select: { nombre: true } } } } } } },
    }),
  ]);
  const jornales: JornalVista[] = js.map((j) => ({
    id: j.id, fecha: dia(j.fecha), empleadoId: j.empleado_id, nombre: j.empleado.nombre, documento: j.empleado.documento,
    valor: j.valor, descripcion: j.descripcion, unidad: j.unidad, liquidado: !!j.liquidacion_id,
  }));
  return {
    dias, jornales, resumen: resumirSemana(jornales, dias),
    liquidacion: liq ? {
      id: liq.id, estado: liq.estado, total: liq.total, personas: liq.personas, jornales: liq.jornales, pagadaEn: liq.pagada_en ? dia(liq.pagada_en) : null,
      cuentaPago: liq.gastos.flatMap((g) => g.pagos).map((p) => p.cuenta?.nombre).find(Boolean) ?? null,
    } : null,
    sinLiquidar: jornales.filter((j) => !j.liquidado).length,
  };
}

/** Jornaleros: los registrados como jornal y los extras o fijos que ya han trabajado como jornaleros. */
export async function jornaleros(soloActivos = false): Promise<Jornalero[]> {
  const es = await prisma.empleado.findMany({
    where: { ...(soloActivos ? { activo: true } : {}), OR: [{ vinculo: "jornal" }, { jornales: { some: {} } }] },
    include: { jornales: { where: { anulado: false }, orderBy: { fecha: "desc" }, take: 1, select: { valor: true, unidad: true } } },
    orderBy: [{ activo: "desc" }, { nombre: "asc" }],
  });
  return es.map((e) => ({
    id: e.id, nombre: e.nombre, documento: e.documento, efectivo: e.pago_efectivo, bancoCodigo: e.banco_codigo, numeroCuenta: e.numero_cuenta, tipoTransaccion: e.tipo_transaccion,
    telefono: e.telefono, activo: e.activo, vinculo: e.vinculo, ultimoValor: e.jornales[0]?.valor ?? null, ultimaUnidad: e.jornales[0]?.unidad ?? null, faltan: faltantes(e),
  }));
}

/** A quién se le paga en una liquidación: total por persona con sus datos de banco. */
export async function beneficiariosJornales(liquidacionId: string): Promise<(Beneficiario & { faltan: string[]; efectivo: boolean })[]> {
  const js = await prisma.jornal.findMany({
    where: { liquidacion_id: liquidacionId, anulado: false },
    include: { empleado: { select: { id: true, nombre: true, documento: true, pago_efectivo: true, banco_codigo: true, numero_cuenta: true, tipo_transaccion: true } } },
  });
  const m = new Map<string, Beneficiario & { faltan: string[]; efectivo: boolean }>();
  for (const j of js) {
    const e = j.empleado;
    const b = m.get(e.id) ?? { nombre: e.nombre, documento: e.documento, bancoCodigo: e.banco_codigo, cuenta: e.numero_cuenta, tipoTransaccion: e.tipo_transaccion, centroCosto: null, total: 0, faltan: faltantes(e), efectivo: e.pago_efectivo };
    b.total += j.valor;
    m.set(e.id, b);
  }
  return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}

/** Últimas semanas con su estado (para saltar entre semanas). */
export async function semanasRecientesJornales(lunesActual: string, n = 10) {
  const lunes = Array.from({ length: n }, (_, i) => sumarDias(lunesActual, -7 * i));
  const desde = lunes[n - 1];
  const [liqs, js] = await Promise.all([
    prisma.liquidacionJornales.findMany({ where: { desde: { gte: aFecha(desde) }, estado: { not: "anulada" } }, select: { desde: true, estado: true, total: true } }),
    prisma.jornal.groupBy({ by: ["fecha"], where: { anulado: false, fecha: { gte: aFecha(desde), lte: aFecha(sumarDias(lunesActual, 6)) } }, _sum: { valor: true } }),
  ]);
  return lunes.map((l) => {
    const liq = liqs.find((x) => dia(x.desde) === l);
    const total = js.filter((x) => dia(x.fecha) >= l && dia(x.fecha) <= sumarDias(l, 6)).reduce((t, x) => t + (x._sum.valor ?? 0), 0);
    return { lunes: l, estado: liq?.estado ?? (total ? "abierta" : "sin jornales"), total: liq?.total ?? total };
  });
}
