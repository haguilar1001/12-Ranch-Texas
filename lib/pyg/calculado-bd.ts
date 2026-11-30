import { prisma } from "@/lib/db";
import { ventaPorProductoMes } from "@/lib/reportes/comparativo";
import { egresosEntre } from "@/lib/egresos/egresos";
import { armarPyg, type Pyg, type UnidadPyg } from "./calculado";

// Datos del estado de resultados calculado de un año, por unidad. Ver lib/pyg/calculado.ts.

const mesBogota = (d: Date) => new Date(d.getTime() - 5 * 3600_000).getUTCMonth(); // 0-11

export interface PygAnio {
  anio: number;
  unidad: UnidadPyg;
  pyg: Pyg;
  /** Meses que se muestran (1..mes actual si es el año en curso). */
  meses: number;
  /** Lo que reportó contabilidad (PDF cargado), por mes, para comparar. Null si no hay. */
  contable: { ingresos: number[]; egresos: number[]; utilidad: number[]; mesesCargados: number[] } | null;
  sinClasificar: { total: number; n: number };
}

export async function pygCalculado(anio: number, unidad: UnidadPyg, mesesMostrar: number): Promise<PygAnio> {
  const desde = new Date(`${anio}-01-01T00:00:00-05:00`);
  const hasta = new Date(`${anio + 1}-01-01T00:00:00-05:00`);
  const quiereParque = unidad !== "granja";
  const quiereGranja = unidad !== "parque";

  const [productos, devol, egresos, ventasGranja, contableLineas] = await Promise.all([
    quiereParque ? ventaPorProductoMes(anio) : Promise.resolve(null),
    quiereParque ? prisma.movimientoCaja.findMany({ where: { tipo: "egreso", clase_egreso: "devolucion", creado_en: { gte: desde, lt: hasta } }, select: { monto: true, creado_en: true } }) : Promise.resolve([]),
    egresosEntre(desde, hasta),
    quiereGranja ? prisma.movimientoProducto.findMany({
      where: { tipo: "venta", anulado: false, fecha: { gte: new Date(Date.UTC(anio, 0, 1)), lt: new Date(Date.UTC(anio + 1, 0, 1)) } },
      select: { fecha: true, valor: true, producto: { select: { nombre: true } } },
    }) : Promise.resolve([]),
    unidad === "granja" ? Promise.resolve([]) : prisma.estadoResultadoLinea.groupBy({ by: ["mes", "seccion"], where: { anio, archivo: { estado: "procesado" } }, _sum: { valor: true } }),
  ]);

  const ingresos: Record<string, number[]> = {};
  if (productos) for (const f of productos.filas) ingresos[f.producto] = [...f.meses, ...new Array(12 - f.meses.length).fill(0)].slice(0, 12);
  for (const v of ventasGranja) {
    const n = unidad === "consolidado" ? "GRANJA" : v.producto.nombre;
    ingresos[n] = ingresos[n] ?? new Array(12).fill(0);
    ingresos[n][v.fecha.getUTCMonth()] += v.valor ?? 0;
  }
  const devoluciones = new Array(12).fill(0);
  for (const d of devol) devoluciones[mesBogota(d.creado_en)] += d.monto;

  const delUnidad = egresos.egresos.filter((e) => (unidad === "parque" ? !e.granja : unidad === "granja" ? e.granja : true));
  const pyg = armarPyg(ingresos, devoluciones, delUnidad.map((e) => ({ grupo: e.grupo, ruta: e.ruta, mes: Number(e.fecha.slice(5, 7)), valor: e.valor })));

  let contable: PygAnio["contable"] = null;
  if (contableLineas.length) {
    const ing = new Array(12).fill(0), egr = new Array(12).fill(0);
    for (const l of contableLineas) {
      if (l.seccion === "ingreso") ing[l.mes - 1] += l._sum.valor ?? 0;
      else egr[l.mes - 1] += l._sum.valor ?? 0;
    }
    contable = { ingresos: ing, egresos: egr, utilidad: ing.map((v, i) => v - egr[i]), mesesCargados: [...new Set(contableLineas.map((l) => l.mes))].sort((a, b) => a - b) };
  }
  return { anio, unidad, pyg, meses: mesesMostrar, contable, sinClasificar: egresos.sinClasificar };
}
