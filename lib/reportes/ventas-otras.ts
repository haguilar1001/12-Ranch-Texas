import { prisma } from "@/lib/db";
import { fechaBogota } from "@/lib/tiempo";
import { LINEA_VENTA_GRANJA } from "@/lib/granja/produccion";

// Ventas fuera de taquilla (arriendos, chucherías…) en los reportes de ventas del parque.
//
// REGLA ÚNICA para todas las pantallas: la venta de la GRANJA que se DIGITA EN LA APP (Granja →
// Producción y ventas) va POR APARTE: no suma al ingreso del parque y se muestra en su propia
// línea. La granja que vino del Excel histórico (carga del Excel de la granja) SÍ suma, como el
// resto del histórico. Así el ingreso da igual en el dashboard, la venta por producto y el comparativo.

const DESDE_EXCEL = { movimiento_granja: { is: { clave_carga: { not: null } } } };

/** Condición Prisma: ventas fuera de taquilla que suman al ingreso del parque. */
export const SUMA_AL_PARQUE = { OR: [{ linea: { not: LINEA_VENTA_GRANJA } }, DESDE_EXCEL] };
/** Condición Prisma: venta de la granja digitada en la app (va por aparte). */
export const GRANJA_APARTE = { linea: LINEA_VENTA_GRANJA, NOT: DESDE_EXCEL };

const diaUTC = (t: string) => new Date(`${t}T00:00:00Z`); // ventas_otras.fecha es una fecha sin hora
const delAnio = (anio: number) => ({ gte: new Date(Date.UTC(anio, 0, 1)), lt: new Date(Date.UTC(anio + 1, 0, 1)) });
const entre = (inicio: Date, fin: Date) => ({ gte: diaUTC(fechaBogota(inicio)), lt: diaUTC(fechaBogota(fin)) });

/** Suma por mes (índice 0 = enero) de las ventas de un año. Pura. */
export function sumarPorMes(ventas: { fecha: Date; valor: number }[], anio: number): number[] {
  const meses = new Array(12).fill(0);
  for (const v of ventas) if (v.fecha.getUTCFullYear() === anio) meses[v.fecha.getUTCMonth()] += v.valor;
  return meses;
}

/** Ventas fuera de taquilla que suman al parque, entre dos instantes [inicio, fin) (días de Bogotá). */
export async function ventasOtrasDelParque(inicio: Date, fin: Date): Promise<{ total: number; porLinea: { linea: string; valor: number }[] }> {
  const filas = await prisma.ventaOtra.groupBy({ by: ["linea"], where: { estado: "activa", fecha: entre(inicio, fin), ...SUMA_AL_PARQUE }, _sum: { valor: true } });
  const porLinea = filas.map((f) => ({ linea: f.linea, valor: f._sum.valor ?? 0 })).sort((a, b) => b.valor - a.valor);
  return { total: porLinea.reduce((t, x) => t + x.valor, 0), porLinea };
}

/** Ventas fuera de taquilla que suman al parque, mes a mes. */
export async function ventasOtrasPorMes(anio: number): Promise<number[]> {
  return sumarPorMes(await prisma.ventaOtra.findMany({ where: { estado: "activa", fecha: delAnio(anio), ...SUMA_AL_PARQUE }, select: { fecha: true, valor: true } }), anio);
}

/** Granja digitada en la app (aparte), entre dos instantes. */
export async function granjaAparteEntre(inicio: Date, fin: Date): Promise<number> {
  const r = await prisma.ventaOtra.aggregate({ where: { estado: "activa", fecha: entre(inicio, fin), ...GRANJA_APARTE }, _sum: { valor: true } });
  return r._sum.valor ?? 0;
}

/** Granja digitada en la app (aparte), mes a mes. */
export async function granjaApartePorMes(anio: number): Promise<number[]> {
  return sumarPorMes(await prisma.ventaOtra.findMany({ where: { estado: "activa", fecha: delAnio(anio), ...GRANJA_APARTE }, select: { fecha: true, valor: true } }), anio);
}
