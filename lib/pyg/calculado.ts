// Estado de resultados CALCULADO por la app (no sale del PDF de contabilidad):
//   Ingresos  = ventas por línea (taquilla + histórico + ventas fuera de taquilla) − devoluciones de caja
//   Egresos   = facturas y pagos registrados + egresos de caja que son gasto, por grupo de rubro
//   Utilidad  = ingresos − egresos
// Por unidad: PARQUE (sin la granja), GRANJA (sus ventas y sus egresos, grupo de rubros GRANJA) y
// CONSOLIDADO (las dos). La parte de armado es PURA para poder probarla.

export type UnidadPyg = "parque" | "granja" | "consolidado";
export const UNIDADES_PYG: { id: UnidadPyg; label: string }[] = [
  { id: "parque", label: "Parque" },
  { id: "granja", label: "Granja" },
  { id: "consolidado", label: "Consolidado" },
];

export interface LineaPyg { nombre: string; meses: number[]; total: number; detalle?: LineaPyg[] }
export interface Pyg {
  ingresos: LineaPyg[];
  devoluciones: LineaPyg | null;
  totalIngresos: LineaPyg;
  egresos: LineaPyg[];
  totalEgresos: LineaPyg;
  utilidad: LineaPyg;
  /** Utilidad / ingresos por mes (null si no hubo ingresos). */
  margen: (number | null)[];
}

const vacio = () => new Array(12).fill(0) as number[];
const linea = (nombre: string, meses: number[], detalle?: LineaPyg[]): LineaPyg => ({ nombre, meses, total: meses.reduce((a, b) => a + b, 0), ...(detalle ? { detalle } : {}) });
const sumar = (xs: number[][]) => xs.reduce((acc, m) => acc.map((v, i) => v + (m[i] ?? 0)), vacio());

/**
 * Arma el estado: ingresos por línea (índice 0 = enero), devoluciones por mes (positivas; se restan)
 * y egresos sueltos con su grupo, rubro y mes (1-12).
 */
export function armarPyg(
  ingresosPorLinea: Record<string, number[]>,
  devoluciones: number[],
  egresos: { grupo: string; ruta: string; mes: number; valor: number }[],
): Pyg {
  const ingresos = Object.entries(ingresosPorLinea)
    .map(([n, m]) => linea(n, m))
    .filter((l) => l.total !== 0)
    .sort((a, b) => b.total - a.total);
  const dev = devoluciones.some((v) => v) ? linea("Devoluciones a clientes", devoluciones.map((v) => (v ? -v : 0))) : null;
  const totalIngresos = linea("Total ingresos", sumar([...ingresos.map((l) => l.meses), ...(dev ? [dev.meses] : [])]));

  const porGrupo = new Map<string, Map<string, number[]>>();
  for (const e of egresos) {
    const g = porGrupo.get(e.grupo) ?? new Map<string, number[]>();
    const r = g.get(e.ruta) ?? vacio();
    r[e.mes - 1] += e.valor;
    g.set(e.ruta, r);
    porGrupo.set(e.grupo, g);
  }
  const egresosLineas = [...porGrupo].map(([grupo, rubros]) => {
    const detalle = [...rubros].map(([ruta, m]) => linea(ruta.split(" › ").slice(1).join(" › ") || ruta, m)).sort((a, b) => b.total - a.total);
    return linea(grupo, sumar(detalle.map((d) => d.meses)), detalle);
  }).sort((a, b) => b.total - a.total);
  const totalEgresos = linea("Total egresos", sumar(egresosLineas.map((l) => l.meses)));
  const utilidad = linea("Utilidad", totalIngresos.meses.map((v, i) => v - totalEgresos.meses[i]));
  return {
    ingresos, devoluciones: dev, totalIngresos, egresos: egresosLineas, totalEgresos, utilidad,
    margen: totalIngresos.meses.map((v, i) => (v ? utilidad.meses[i] / v : null)),
  };
}
