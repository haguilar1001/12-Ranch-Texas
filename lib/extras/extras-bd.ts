import { prisma, type Tx } from "@/lib/db";
import { liquidar, diasSemana, sumarDias, type Tarifa, type Beneficiario } from "./extras";

// Consultas de extras. La lógica (tarifas, festivos, liquidación, archivos) está en ./extras (pura).

export const dia = (d: Date) => d.toISOString().slice(0, 10);
export const aFecha = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T00:00:00Z`);

export const RUTA_RUBRO_EXTRAS = ["NÓMINA Y PRESTACIONES", "PERSONAL EXTRA"];

/** Tarifas de todos los cargos, por id de cargo. */
export async function tarifasPorCargo(): Promise<Map<string, Tarifa[]>> {
  const ts = await prisma.tarifaCargoExtra.findMany();
  const m = new Map<string, Tarifa[]>();
  for (const t of ts) m.set(t.cargo_extra_id, [...(m.get(t.cargo_extra_id) ?? []), { ordinario: t.ordinario, domingoFestivo: t.domingo_festivo, vigenteDesde: dia(t.vigente_desde) }]);
  return m;
}

export const CLAVES_EXTRAS = [
  "extras_nit_pagador", "extras_tipo_pago", "extras_cuenta_debito", "extras_tipo_cuenta_debito", "extras_empresa",
  "extras_consecutivo_p3", "extras_consecutivo_l15", "extras_cuenta_gasto", "extras_cuenta_pasivo", "extras_cuenta_banco",
] as const;
export type ClaveExtras = (typeof CLAVES_EXTRAS)[number];

export async function parametrosExtras(db: Tx | typeof prisma = prisma): Promise<Record<ClaveExtras, string>> {
  const ps = await db.parametro.findMany({ where: { clave: { in: [...CLAVES_EXTRAS] } } });
  return Object.fromEntries(CLAVES_EXTRAS.map((k) => [k, ps.find((p) => p.clave === k)?.valor ?? ""])) as Record<ClaveExtras, string>;
}

/** Id del rubro Nómina › Personal extra (lo crea si no existe). */
export async function rubroPersonalExtra(tx: Tx, usuarioId: string): Promise<string> {
  const [g, r] = RUTA_RUBRO_EXTRAS;
  let grupo = await tx.rubroGasto.findFirst({ where: { nombre: { equals: g, mode: "insensitive" }, padre_id: null } });
  if (!grupo) grupo = await tx.rubroGasto.create({ data: { nombre: g, nivel: "grupo", creado_por: usuarioId } });
  const rubro = await tx.rubroGasto.findFirst({ where: { nombre: { equals: r, mode: "insensitive" }, padre_id: grupo.id } });
  return rubro?.id ?? (await tx.rubroGasto.create({ data: { nombre: r, nivel: "rubro", padre_id: grupo.id, creado_por: usuarioId } })).id;
}

export interface JornadaVista {
  id: string; fecha: string; empleadoId: string; nombre: string; documento: string | null; cargoId: string; cargo: string;
  areaId: string | null; area: string | null; tipoDia: "ordinario" | "domingo_festivo"; valor: number; observacion: string | null;
  liquidada: boolean; creadoPor: string | null;
}

const incluir = {
  empleado: { select: { nombre: true, documento: true } },
  cargo: { select: { nombre: true } },
  area: { select: { nombre: true } },
} as const;

/** Jornadas (no anuladas) entre dos fechas, inclusive. */
export async function jornadasEntre(desde: string, hasta: string): Promise<JornadaVista[]> {
  const js = await prisma.jornadaExtra.findMany({
    where: { anulado: false, fecha: { gte: aFecha(desde), lte: aFecha(hasta) } },
    include: incluir,
    orderBy: [{ fecha: "asc" }, { creado_en: "asc" }],
  });
  return js.map((j) => ({
    id: j.id, fecha: dia(j.fecha), empleadoId: j.empleado_id, nombre: j.empleado.nombre, documento: j.empleado.documento, cargoId: j.cargo_extra_id,
    cargo: j.cargo.nombre, areaId: j.area_id, area: j.area?.nombre ?? null, tipoDia: j.tipo_dia, valor: j.valor, observacion: j.observacion,
    liquidada: !!j.liquidacion_id, creadoPor: j.creado_por,
  }));
}

/** La semana (lunes a domingo): jornadas, liquidación calculada y la liquidación guardada si ya se cerró. */
export async function semanaExtras(lunes: string) {
  const dias = diasSemana(lunes);
  const [jornadas, liq] = await Promise.all([
    jornadasEntre(lunes, dias[6]),
    prisma.liquidacionExtras.findFirst({
      where: { desde: aFecha(lunes), estado: { not: "anulada" } },
      include: { gastos: { select: { id: true, estado: true, pagos: { where: { anulado: false }, select: { cuenta: { select: { nombre: true } }, fecha: true } } } } },
    }),
  ]);
  const calc = liquidar(jornadas.map((j) => ({ empleadoId: j.empleadoId, nombre: j.nombre, fecha: j.fecha, valor: j.valor, cargo: j.cargo, area: j.area })), dias);
  return {
    dias, jornadas, calc,
    liquidacion: liq ? {
      id: liq.id, estado: liq.estado, total: liq.total, personas: liq.personas, jornadas: liq.jornadas, numeroP3: liq.numero_p3, numeroL15: liq.numero_l15,
      pagadaEn: liq.pagada_en ? dia(liq.pagada_en) : null, gastoId: liq.gastos[0]?.id ?? null,
      cuentaPago: liq.gastos[0]?.pagos[0]?.cuenta.nombre ?? null, origen: liq.origen,
    } : null,
    // Jornadas registradas después de cerrar (quedan por fuera de la liquidación).
    sinLiquidar: liq ? jornadas.filter((j) => !j.liquidada).length : 0,
  };
}

/** Beneficiarios de una liquidación: total por persona con sus datos de pago. */
export async function beneficiariosLiquidacion(liquidacionId: string): Promise<(Beneficiario & { faltan: string[] })[]> {
  const js = await prisma.jornadaExtra.findMany({
    where: { liquidacion_id: liquidacionId, anulado: false },
    include: { empleado: { select: { id: true, nombre: true, documento: true, banco_codigo: true, numero_cuenta: true, tipo_transaccion: true, area: { select: { centro_costo: true } } } }, area: { select: { centro_costo: true } } },
  });
  const m = new Map<string, Beneficiario & { faltan: string[] }>();
  for (const j of js) {
    const e = j.empleado;
    const b = m.get(e.id) ?? {
      nombre: e.nombre, documento: e.documento, bancoCodigo: e.banco_codigo, cuenta: e.numero_cuenta, tipoTransaccion: e.tipo_transaccion,
      centroCosto: e.area?.centro_costo ?? j.area?.centro_costo ?? null, total: 0, faltan: [],
    };
    b.total += j.valor;
    m.set(e.id, b);
  }
  const lista = [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
  for (const b of lista) b.faltan = [!b.documento && "cédula", !b.bancoCodigo && "banco", !b.cuenta && "cuenta"].filter((x): x is string => !!x);
  return lista;
}

/** Semanas recientes con su estado, para el selector. */
export async function semanasRecientes(lunesActual: string, n = 10) {
  const desde = sumarDias(lunesActual, -7 * (n - 1));
  const [liqs, js] = await Promise.all([
    prisma.liquidacionExtras.findMany({ where: { desde: { gte: aFecha(desde) }, estado: { not: "anulada" } }, select: { desde: true, estado: true, total: true } }),
    prisma.jornadaExtra.groupBy({ by: ["fecha"], where: { anulado: false, fecha: { gte: aFecha(desde), lte: aFecha(sumarDias(lunesActual, 6)) } }, _sum: { valor: true } }),
  ]);
  return Array.from({ length: n }, (_, i) => {
    const l = sumarDias(lunesActual, -7 * i);
    const fin = sumarDias(l, 6);
    const liq = liqs.find((x) => dia(x.desde) === l);
    const total = js.filter((x) => dia(x.fecha) >= l && dia(x.fecha) <= fin).reduce((t, x) => t + (x._sum.valor ?? 0), 0);
    return { lunes: l, estado: liq?.estado ?? (total ? "abierta" : "sin jornadas"), total: liq?.total ?? total };
  });
}
