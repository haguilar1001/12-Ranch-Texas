import { prisma } from "@/lib/db";
import { fechaBogota } from "@/lib/tiempo";
import { LINEA_VENTA_GRANJA } from "@/lib/granja/produccion";

// Ventas fuera de taquilla (arriendos, chucherías…) para sumarlas al ingreso del parque en el
// dashboard. Lo de la GRANJA (huevos, queso, suero) NO entra: se mira aparte, en su módulo.

/** Líneas que no se suman al ingreso del parque. */
export const LINEAS_FUERA_DEL_INGRESO = [LINEA_VENTA_GRANJA];

const diaUTC = (t: string) => new Date(`${t}T00:00:00Z`); // ventas_otras.fecha es una fecha sin hora

/** Suma por mes (índice 0 = enero) de las ventas de un año, sin las líneas excluidas. Pura. */
export function sumarPorMes(ventas: { fecha: Date; linea: string; valor: number }[], anio: number): number[] {
  const meses = new Array(12).fill(0);
  for (const v of ventas) {
    if (v.fecha.getUTCFullYear() !== anio || LINEAS_FUERA_DEL_INGRESO.includes(v.linea)) continue;
    meses[v.fecha.getUTCMonth()] += v.valor;
  }
  return meses;
}

/** Ventas fuera de taquilla activas, sin la granja, entre dos instantes [inicio, fin) (días de Bogotá). */
export async function ventasOtrasSinGranja(inicio: Date, fin: Date): Promise<{ total: number; porLinea: { linea: string; valor: number }[] }> {
  const filas = await prisma.ventaOtra.groupBy({
    by: ["linea"],
    where: { estado: "activa", linea: { notIn: LINEAS_FUERA_DEL_INGRESO }, fecha: { gte: diaUTC(fechaBogota(inicio)), lt: diaUTC(fechaBogota(fin)) } },
    _sum: { valor: true },
  });
  const porLinea = filas.map((f) => ({ linea: f.linea, valor: f._sum.valor ?? 0 })).sort((a, b) => b.valor - a.valor);
  return { total: porLinea.reduce((t, x) => t + x.valor, 0), porLinea };
}

/** Ventas fuera de taquilla del año, sin la granja, mes a mes. */
export async function ventasOtrasPorMes(anio: number): Promise<number[]> {
  const ventas = await prisma.ventaOtra.findMany({
    where: { estado: "activa", fecha: { gte: new Date(Date.UTC(anio, 0, 1)), lt: new Date(Date.UTC(anio + 1, 0, 1)) } },
    select: { fecha: true, linea: true, valor: true },
  });
  return sumarPorMes(ventas, anio);
}
