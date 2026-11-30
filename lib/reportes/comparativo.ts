import { prisma } from "../db";
import { SUMA_AL_PARQUE, LINEA_EXCLUIDA } from "./ventas-otras";

// Comparativos año vs. año uniendo dos fuentes:
//  - `ventas_historicas`: venta agregada por línea (Excel de operación + ajustes de los cuadros
//    "mes x producto" de la gerencia, ver scripts/cuadrar-cuadro-mes-producto.ts).
//  - Taquilla en vivo (`ventas` completadas, sin cajas de prueba).
//  - Ventas que no pasan por taquilla (`ventas_otras` activas: arriendos, chucherías…), que se
//    suman como una línea más del histórico. La GRANJA no entra en ningún reporte de ventas
//    (ni del histórico ni de las ventas fuera de taquilla): se ve solo en su módulo.
//
// Regla de CORTE POR MES: la taquilla vende ENTRADAS y EVENTOS. Desde el PRIMER MES COMPLETO de
// taquilla (el mes siguiente a la primera venta real; la taquilla arrancó el 12-sep-2026, así que
// desde octubre) esas dos líneas salen de la taquilla; antes, del histórico. El mes de arranque se
// toma del histórico porque la taquilla no lo cubre entero. Las demás líneas (ARRIENDOS,
// CHUCHERÍAS…) siempre salen del histórico. Así ningún mes se cuenta dos veces.

export const LINEAS_TAQUILLA = ["ENTRADAS", "EVENTOS"] as const;
export type LineaTaquilla = (typeof LINEAS_TAQUILLA)[number];

/** Tipos de visitante de taquilla que se reportan en la línea EVENTOS (el resto es ENTRADAS). */
const TIPOS_EVENTO = new Set(["EVENTOS VARIOS"]);

export type FuenteMes = "historico" | "taquilla" | null;

export interface InicioTaquilla { anio: number; mes: number }

const esLineaTaquilla = (p: string): p is LineaTaquilla => (LINEAS_TAQUILLA as readonly string[]).includes(p);

/** ¿La taquilla en vivo cuenta para este filtro de producto? */
export function incluyeTaquilla(producto?: string): boolean {
  return !producto || esLineaTaquilla(producto);
}

/** ¿El mes ya es posterior al de arranque de la taquilla (mes completo)? */
export function mesUsaTaquilla(inicio: InicioTaquilla | null, anio: number, mes: number): boolean {
  return !!inicio && anio * 12 + mes > inicio.anio * 12 + inicio.mes;
}

/**
 * Valor de un mes: histórico de todas las líneas, salvo ENTRADAS/EVENTOS en los meses de taquilla,
 * que se reemplazan por la taquilla. `producto` filtra a una sola línea.
 */
export function combinarMes(
  historico: Record<string, number>,
  taquilla: Record<LineaTaquilla, number>,
  usaTaquilla: boolean,
  producto?: string,
): { valor: number; fuente: FuenteMes } {
  let hist = 0;
  for (const [linea, v] of Object.entries(historico)) {
    if (producto && linea !== producto) continue;
    if (usaTaquilla && esLineaTaquilla(linea)) continue;
    hist += v;
  }
  let taq = 0;
  if (usaTaquilla) {
    for (const linea of LINEAS_TAQUILLA) if (!producto || linea === producto) taq += taquilla[linea] ?? 0;
  }
  const valor = hist + taq;
  // Sin valor no hay fuente que mostrar (p. ej. un mes que aún no llega).
  const fuente: FuenteMes = !valor ? null : usaTaquilla && incluyeTaquilla(producto) ? "taquilla" : "historico";
  return { valor, fuente };
}

/** Mes (hora Bogotá) de la primera venta real de taquilla, o null si aún no hay. */
export async function inicioTaquilla(): Promise<InicioTaquilla | null> {
  const v = await prisma.venta.findFirst({
    where: { estado: "completada", turno: { caja: { es_prueba: false } } },
    orderBy: { creado_en: "asc" },
    select: { creado_en: true },
  });
  if (!v) return null;
  const b = new Date(v.creado_en.getTime() - 5 * 3600000);
  return { anio: b.getUTCFullYear(), mes: b.getUTCMonth() + 1 };
}

/** Taquilla por mes y línea (ENTRADAS / EVENTOS), sin cajas de prueba. */
export async function taquillaPorMesYLinea(anio: number): Promise<Record<LineaTaquilla, number>[]> {
  const detalle = await prisma.ventaDetalle.findMany({
    where: {
      venta: {
        estado: "completada",
        creado_en: { gte: new Date(`${anio}-01-01T00:00:00-05:00`), lt: new Date(`${anio + 1}-01-01T00:00:00-05:00`) },
        turno: { caja: { es_prueba: false } },
      },
    },
    select: { cantidad: true, valor_cobrado: true, tipo_visitante: { select: { nombre: true } }, venta: { select: { creado_en: true } } },
  });
  const meses = Array.from({ length: 12 }, () => ({ ENTRADAS: 0, EVENTOS: 0 }));
  for (const d of detalle) {
    const i = new Date(d.venta.creado_en.getTime() - 5 * 3600000).getUTCMonth();
    const linea: LineaTaquilla = TIPOS_EVENTO.has(d.tipo_visitante.nombre.trim().toUpperCase()) ? "EVENTOS" : "ENTRADAS";
    meses[i][linea] += d.cantidad * d.valor_cobrado;
  }
  return meses;
}

export async function productosVentaHistorica(): Promise<string[]> {
  const [hist, otras] = await Promise.all([
    prisma.ventaHistorica.findMany({ where: { producto: { not: LINEA_EXCLUIDA } }, distinct: ["producto"], select: { producto: true } }),
    prisma.ventaOtra.findMany({ where: { estado: "activa", ...SUMA_AL_PARQUE }, distinct: ["linea"], select: { linea: true } }),
  ]);
  return [...new Set([...hist.map((r) => r.producto), ...otras.map((o) => o.linea), ...LINEAS_TAQUILLA])].sort();
}

/** Histórico + ventas fuera de taquilla, por mes y línea. */
async function historicoPorMesYLinea(anio: number): Promise<Record<string, number>[]> {
  const [rows, otras] = await Promise.all([
    prisma.ventaHistorica.groupBy({ by: ["mes", "producto"], where: { anio, producto: { not: LINEA_EXCLUIDA } }, _sum: { valor: true } }),
    prisma.ventaOtra.findMany({
      where: { estado: "activa", fecha: { gte: new Date(Date.UTC(anio, 0, 1)), lt: new Date(Date.UTC(anio + 1, 0, 1)) }, ...SUMA_AL_PARQUE },
      select: { fecha: true, linea: true, valor: true },
    }),
  ]);
  const meses: Record<string, number>[] = Array.from({ length: 12 }, () => ({}));
  const sumar = (i: number, linea: string, v: number) => { meses[i][linea] = (meses[i][linea] ?? 0) + v; };
  for (const r of rows) sumar(r.mes - 1, r.producto, r._sum.valor ?? 0);
  for (const o of otras) sumar(o.fecha.getUTCMonth(), o.linea, o.valor);
  return meses;
}

/** Meses combinados (histórico + taquilla) de un año. */
async function mesesCombinados(anio: number, producto: string | undefined, inicio: InicioTaquilla | null) {
  const [hist, taq] = await Promise.all([
    historicoPorMesYLinea(anio),
    inicio && anio >= inicio.anio ? taquillaPorMesYLinea(anio) : Promise.resolve(null),
  ]);
  return hist.map((h, i) =>
    combinarMes(h, taq?.[i] ?? { ENTRADAS: 0, EVENTOS: 0 }, mesUsaTaquilla(inicio, anio, i + 1), producto),
  );
}

/** Años con datos (histórico o taquilla) y su total combinado. */
export async function resumenAnual(producto?: string): Promise<{ anio: number; total: number }[]> {
  const inicio = await inicioTaquilla();
  const anios = new Set<number>();
  const hist = await prisma.ventaHistorica.groupBy({ by: ["anio"], where: { producto: producto ? producto : { not: LINEA_EXCLUIDA } } });
  hist.forEach((r) => anios.add(r.anio));
  const otras = await prisma.ventaOtra.findMany({ where: { estado: "activa", ...SUMA_AL_PARQUE, ...(producto ? { linea: producto } : {}) }, select: { fecha: true } });
  otras.forEach((o) => anios.add(o.fecha.getUTCFullYear()));
  if (inicio && incluyeTaquilla(producto)) {
    const hoy = new Date(Date.now() - 5 * 3600000).getUTCFullYear();
    for (let a = inicio.anio; a <= hoy; a++) anios.add(a);
  }
  const lista = [...anios].sort((a, b) => a - b);
  const totales = await Promise.all(lista.map((a) => mesesCombinados(a, producto, inicio)));
  return lista.map((anio, i) => ({ anio, total: totales[i].reduce((s, m) => s + m.valor, 0) }));
}

export interface FilaMesComparativo {
  mes: number;
  anterior: number;
  actual: number;
  fuenteAnterior: FuenteMes;
  fuenteActual: FuenteMes;
  /** El mes del año actual aún no empieza: no se compara (ni −100 % ni barra). */
  futuro: boolean;
  /** Es el mes que va corriendo: está a medias, así que no entra en los totales comparables. */
  enCurso: boolean;
}

export interface Comparativo {
  meses: FilaMesComparativo[];
  totalActual: number;
  /** Año anterior SOLO en los meses transcurridos del año actual (comparación pareja). */
  totalAnterior: number;
  /** Año anterior completo (12 meses), como referencia. */
  totalAnteriorAnio: number;
  /** "ene–nov" si el año va a medias; null si ya están todos los meses. */
  periodo: string | null;
}

const MES_CORTO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Totales comparables: el año anterior se suma solo en los meses que ya pasaron este año. */
export function totalesComparables(meses: FilaMesComparativo[]): Omit<Comparativo, "meses"> {
  // Solo meses cerrados: el mes en curso (a medias) contra el mes completo del año anterior
  // castigaría el total sin razón.
  const transcurridos = meses.filter((m) => !m.futuro && !m.enCurso);
  const n = transcurridos.length;
  return {
    totalActual: transcurridos.reduce((a, m) => a + m.actual, 0),
    totalAnterior: transcurridos.reduce((a, m) => a + m.anterior, 0),
    totalAnteriorAnio: meses.reduce((a, m) => a + m.anterior, 0),
    periodo: n === 12 ? null : n === 0 ? "—" : n === 1 ? MES_CORTO[0] : `${MES_CORTO[0]}–${MES_CORTO[n - 1]}`,
  };
}

/** Comparativo mensual del año vs. el año anterior (opcionalmente por producto). */
/** ¿El mes (año, mes) todavía no empieza, según la fecha de Bogotá `hoy` (yyyy-mm-dd)? */
export function esMesFuturo(anio: number, mes: number, hoy: string): boolean {
  const [ha, hm] = hoy.split("-").map(Number);
  return anio * 12 + mes > ha * 12 + hm;
}

export async function comparativoAnual(anio: number, producto?: string): Promise<Comparativo> {
  const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  const inicio = await inicioTaquilla();
  const [act, ant] = await Promise.all([mesesCombinados(anio, producto, inicio), mesesCombinados(anio - 1, producto, inicio)]);
  const meses = act.map((m, i) => ({
    mes: i + 1,
    actual: m.valor,
    anterior: ant[i].valor,
    fuenteActual: m.fuente,
    fuenteAnterior: ant[i].fuente,
    futuro: esMesFuturo(anio, i + 1, hoy),
    enCurso: `${anio}-${String(i + 1).padStart(2, "0")}` === hoy.slice(0, 7),
  }));
  return { meses, ...totalesComparables(meses) };
}

// ------------------------- Venta por producto y mes -------------------------

export interface FilaProductoMes {
  producto: string;
  /** Venta por mes (índice 0 = enero) con las mismas reglas del comparativo. */
  meses: number[];
  /** Meses cuyo valor sale de la taquilla en vivo. */
  taquilla: boolean[];
  total: number;
  /** Este año, solo meses cerrados (sin el mes en curso): la base justa para comparar. */
  totalComparable: number;
  /** El mismo producto el año anterior, en esos mismos meses cerrados. */
  totalAnterior: number;
}

/** Cuadro producto × mes de un año: histórico + ventas fuera de taquilla + taquilla (corte por mes). */
export async function ventaPorProductoMes(anio: number): Promise<{ filas: FilaProductoMes[]; mesesTranscurridos: number; mesesCerrados: number }> {
  const inicio = await inicioTaquilla();
  const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  const datos = async (a: number) => {
    const [hist, taq] = await Promise.all([historicoPorMesYLinea(a), inicio && a >= inicio.anio ? taquillaPorMesYLinea(a) : Promise.resolve(null)]);
    return { hist, taq };
  };
  const [act, ant] = await Promise.all([datos(anio), datos(anio - 1)]);
  const productos = new Set<string>(LINEAS_TAQUILLA);
  for (const d of [act, ant]) d.hist.forEach((h) => Object.keys(h).forEach((p) => productos.add(p)));
  const mesesTranscurridos = Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => !esMesFuturo(anio, m, hoy)).length;
  const enCurso = +hoy.slice(0, 4) === anio;
  const mesesCerrados = enCurso ? mesesTranscurridos - 1 : mesesTranscurridos;

  const valores = (d: typeof act, a: number, p: string) =>
    d.hist.map((h, i) => combinarMes(h, d.taq?.[i] ?? { ENTRADAS: 0, EVENTOS: 0 }, mesUsaTaquilla(inicio, a, i + 1), p));

  const filas = [...productos].map((producto) => {
    const v = valores(act, anio, producto), w = valores(ant, anio - 1, producto);
    return {
      producto,
      meses: v.map((x) => x.valor),
      taquilla: v.map((x) => x.fuente === "taquilla"),
      total: v.reduce((t, x) => t + x.valor, 0),
      totalComparable: v.slice(0, mesesCerrados).reduce((t, x) => t + x.valor, 0),
      totalAnterior: w.slice(0, mesesCerrados).reduce((t, x) => t + x.valor, 0),
    };
  }).filter((f) => f.total !== 0 || f.totalAnterior !== 0);
  filas.sort((a, b) => b.total - a.total || b.totalAnterior - a.totalAnterior);
  return { filas, mesesTranscurridos, mesesCerrados };
}
