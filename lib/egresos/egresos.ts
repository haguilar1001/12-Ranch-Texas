import { prisma } from "@/lib/db";
import { fechaBogota } from "@/lib/tiempo";
import { rutaRubro } from "@/lib/catalogos/validar";

// Todos los egresos de un período en un solo lugar: las facturas y pagos registrados en Egresos
// (gastos) y los egresos de caja que son GASTO. Los recaudos (efectivo que va a la oficina) no son
// gasto; las devoluciones a clientes restan ventas; lo sin clasificar se avisa para revisarlo.
// Es la misma base que usa el estado de resultados calculado.

export interface Egreso {
  origen: "factura" | "caja";
  id: string;
  fecha: string; // aaaa-mm-dd (Bogotá)
  descripcion: string;
  tercero: string | null;
  rubroId: string;
  ruta: string; // GRUPO › RUBRO › SUBRUBRO
  grupo: string;
  valor: number;
  pendiente: boolean; // factura por pagar
  granja: boolean; // egreso de la granja (unidad aparte)
}

export interface EgresosPeriodo {
  egresos: Egreso[];
  total: number;
  porGrupo: { grupo: string; valor: number }[];
  recaudos: { total: number; n: number };
  devoluciones: { total: number; n: number };
  otros: { total: number; n: number };
  sinClasificar: { total: number; n: number };
}

/** Grupo de rubros que es de la granja (unidad aparte en el estado de resultados). */
export const GRUPO_GRANJA = "GRANJA";

/**
 * Lo que una factura cuesta al parque: base + IVA. Las retenciones NO bajan el gasto (son plata que
 * se le paga a la DIAN en vez del proveedor). Registros sin base (viejos) usan el total.
 */
export const costoFactura = (g: { base_gravable: number; iva: number; total: number }) => (g.base_gravable > 0 ? g.base_gravable + g.iva : g.total);

export async function egresosEntre(desde: Date, hasta: Date): Promise<EgresosPeriodo> {
  const [gastos, caja, rubros] = await Promise.all([
    prisma.gasto.findMany({
      where: { estado: { not: "anulado" }, fecha_gasto: { gte: desde, lt: hasta } },
      select: { id: true, fecha_gasto: true, descripcion: true, total: true, base_gravable: true, iva: true, estado: true, rubro_gasto_id: true, proveedor: { select: { nombre: true } } },
    }),
    prisma.movimientoCaja.findMany({
      where: { tipo: "egreso", creado_en: { gte: desde, lt: hasta } },
      select: { id: true, creado_en: true, concepto: true, tercero: true, monto: true, clase_egreso: true, rubro_gasto_id: true },
    }),
    prisma.rubroGasto.findMany({ select: { id: true, nombre: true, padre_id: true } }),
  ]);
  const mapa = new Map(rubros.map((r) => [r.id, { nombre: r.nombre, padre_id: r.padre_id }]));
  const ruta = (id: string) => rutaRubro(id, mapa) || "SIN RUBRO";
  const grupo = (id: string) => ruta(id).split(" › ")[0];

  const egresos: Egreso[] = [
    ...gastos.map((g) => ({
      origen: "factura" as const, id: g.id, fecha: fechaBogota(g.fecha_gasto), descripcion: g.descripcion, tercero: g.proveedor?.nombre ?? null,
      rubroId: g.rubro_gasto_id, ruta: ruta(g.rubro_gasto_id), grupo: grupo(g.rubro_gasto_id), valor: costoFactura(g), pendiente: g.estado === "pendiente",
      granja: grupo(g.rubro_gasto_id) === GRUPO_GRANJA,
    })),
    ...caja.filter((m) => m.clase_egreso === "gasto" && m.rubro_gasto_id).map((m) => ({
      origen: "caja" as const, id: m.id, fecha: fechaBogota(m.creado_en), descripcion: m.concepto, tercero: m.tercero,
      rubroId: m.rubro_gasto_id!, ruta: ruta(m.rubro_gasto_id!), grupo: grupo(m.rubro_gasto_id!), valor: m.monto, pendiente: false,
      granja: grupo(m.rubro_gasto_id!) === GRUPO_GRANJA,
    })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));

  const suma = (xs: { monto: number }[]) => ({ total: xs.reduce((t, x) => t + x.monto, 0), n: xs.length });
  const porGrupo = new Map<string, number>();
  for (const e of egresos) porGrupo.set(e.grupo, (porGrupo.get(e.grupo) ?? 0) + e.valor);
  return {
    egresos,
    total: egresos.reduce((t, e) => t + e.valor, 0),
    porGrupo: [...porGrupo].map(([g, valor]) => ({ grupo: g, valor })).sort((a, b) => b.valor - a.valor),
    recaudos: suma(caja.filter((m) => m.clase_egreso === "recaudo")),
    devoluciones: suma(caja.filter((m) => m.clase_egreso === "devolucion")),
    otros: suma(caja.filter((m) => m.clase_egreso === "otro")),
    sinClasificar: suma(caja.filter((m) => !m.clase_egreso || (m.clase_egreso === "gasto" && !m.rubro_gasto_id))),
  };
}
