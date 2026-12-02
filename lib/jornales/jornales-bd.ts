import { prisma, type Tx } from "@/lib/db";
import { diasSemana, sumarDias } from "@/lib/extras/extras";
import { resumirSemana, RUBRO_JORNALES, type UnidadJornal } from "./jornales";

// Consultas de jornales. La lógica está en ./jornales (pura).

const dia = (d: Date) => d.toISOString().slice(0, 10);
const aFecha = (f: string) => new Date(`${f}T00:00:00Z`);

export interface JornalVista { id: string; fecha: string; nombre: string; documento: string | null; valor: number; descripcion: string; unidad: string; liquidado: boolean }

/** Id del rubro de mantenimiento de la unidad (lo crea si no existe). */
export async function rubroJornales(tx: Tx, unidad: UnidadJornal, usuarioId: string): Promise<string> {
  const [g, r] = RUBRO_JORNALES[unidad];
  let grupo = await tx.rubroGasto.findFirst({ where: { nombre: { equals: g, mode: "insensitive" }, padre_id: null } });
  if (!grupo) grupo = await tx.rubroGasto.create({ data: { nombre: g, nivel: "grupo", creado_por: usuarioId } });
  const rubro = await tx.rubroGasto.findFirst({ where: { nombre: { equals: r, mode: "insensitive" }, padre_id: grupo.id } });
  return rubro?.id ?? (await tx.rubroGasto.create({ data: { nombre: r, nivel: "rubro", padre_id: grupo.id, creado_por: usuarioId } })).id;
}

export async function semanaJornales(lunes: string) {
  const dias = diasSemana(lunes);
  const domingo = sumarDias(lunes, 6);
  const [js, liq] = await Promise.all([
    prisma.jornal.findMany({ where: { anulado: false, fecha: { gte: aFecha(lunes), lte: aFecha(domingo) } }, orderBy: [{ fecha: "asc" }, { nombre: "asc" }] }),
    prisma.liquidacionJornales.findFirst({
      where: { desde: aFecha(lunes), estado: { not: "anulada" } },
      include: { gastos: { where: { estado: { not: "anulado" } }, include: { pagos: { where: { anulado: false }, include: { cuenta: { select: { nombre: true } } } } } } },
    }),
  ]);
  const jornales: JornalVista[] = js.map((j) => ({ id: j.id, fecha: dia(j.fecha), nombre: j.nombre, documento: j.documento, valor: j.valor, descripcion: j.descripcion, unidad: j.unidad, liquidado: !!j.liquidacion_id }));
  const resumen = resumirSemana(jornales, dias);
  return {
    dias, jornales, resumen,
    liquidacion: liq ? {
      id: liq.id, estado: liq.estado, total: liq.total, personas: liq.personas, jornales: liq.jornales, pagadaEn: liq.pagada_en ? dia(liq.pagada_en) : null,
      cuentaPago: liq.gastos.flatMap((g) => g.pagos).map((p) => p.cuenta?.nombre).find(Boolean) ?? null,
    } : null,
    sinLiquidar: jornales.filter((j) => !j.liquidado).length,
  };
}

/** Jornaleros ya vistos (para autocompletar): nombre, cédula y el último valor del día. */
export async function jornalerosConocidos() {
  const js = await prisma.jornal.findMany({ where: { anulado: false }, orderBy: { fecha: "desc" }, select: { nombre: true, documento: true, valor: true, unidad: true }, take: 2000 });
  const m = new Map<string, { nombre: string; documento: string | null; valor: number; unidad: string }>();
  for (const j of js) if (!m.has(j.nombre)) m.set(j.nombre, { nombre: j.nombre, documento: j.documento, valor: j.valor, unidad: j.unidad });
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
