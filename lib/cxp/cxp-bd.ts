import { prisma } from "@/lib/db";
import { saldoFactura, pagadoFactura, tramo, resumenVencimientos, resumenRetenciones, type Tramo } from "./cxp";

// Consultas de cuentas por pagar. La lógica está en ./cxp (pura).

const dia = (d: Date) => d.toISOString().slice(0, 10);
const diaBogota = (d: Date) => new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 10);

/** Valor de la UVT de un año (el último cargado si falta ese año). */
export async function valorUvt(anio: number): Promise<{ anio: number; valor: number }> {
  const ps = await prisma.parametro.findMany({ where: { clave: { startsWith: "uvt_" } } });
  const lista = ps.map((p) => ({ anio: Number(p.clave.slice(4)), valor: Number(p.valor) })).filter((p) => p.valor > 0).sort((a, b) => b.anio - a.anio);
  return lista.find((p) => p.anio === anio) ?? lista.find((p) => p.anio < anio) ?? lista[0] ?? { anio, valor: 0 };
}

export async function conceptosRetencion(soloActivos = true) {
  const cs = await prisma.conceptoRetencion.findMany({ where: soloActivos ? { activo: true } : {}, orderBy: [{ tipo: "asc" }, { orden: "asc" }, { nombre: "asc" }] });
  return cs.map((c) => ({ id: c.id, tipo: c.tipo, nombre: c.nombre, tarifaPbs: c.tarifa_pbs, baseMinimaUvt: c.base_minima_uvt, orden: c.orden, activo: c.activo }));
}

export interface FacturaPorPagar {
  id: string; proveedor: string; nit: string | null; numero: string | null; descripcion: string; rubro: string;
  fecha: string; vence: string; tramo: Tramo; total: number; pagado: number; saldo: number;
  programada: string | null; cuentaProgramadaId: string | null; cuentaProgramada: string | null;
  pagos: { id: string; fecha: string; valor: number; cuenta: string; referencia: string | null; anulado: boolean }[];
}

/** Facturas con saldo por pagar, de la que vence primero a la última. */
export async function facturasPorPagar(hoy: string): Promise<FacturaPorPagar[]> {
  const gs = await prisma.gasto.findMany({
    where: { estado: "pendiente" },
    include: {
      proveedor: { select: { nombre: true, nit_cedula: true } },
      rubro: { select: { nombre: true } },
      cuenta_programada: { select: { nombre: true } },
      pagos: { include: { cuenta: { select: { nombre: true } } }, orderBy: { fecha: "asc" } },
    },
  });
  return gs
    .map((g) => {
      const pagos = g.pagos.map((p) => ({ valor: p.valor, anulado: p.anulado }));
      const vence = g.fecha_vencimiento ? dia(g.fecha_vencimiento) : diaBogota(g.fecha_gasto);
      return {
        id: g.id, proveedor: g.proveedor?.nombre ?? "SIN PROVEEDOR", nit: g.proveedor?.nit_cedula ?? null, numero: g.numero_factura,
        descripcion: g.descripcion, rubro: g.rubro.nombre, fecha: diaBogota(g.fecha_gasto), vence, tramo: tramo(vence, hoy),
        total: g.total, pagado: pagadoFactura({ total: g.total, estado: g.estado, pagos }), saldo: saldoFactura({ total: g.total, estado: g.estado, pagos }),
        programada: g.fecha_programada ? dia(g.fecha_programada) : null, cuentaProgramadaId: g.cuenta_programada_id, cuentaProgramada: g.cuenta_programada?.nombre ?? null,
        pagos: g.pagos.map((p) => ({ id: p.id, fecha: dia(p.fecha), valor: p.valor, cuenta: p.cuenta.nombre, referencia: p.referencia, anulado: p.anulado })),
      };
    })
    .filter((f) => f.saldo > 0)
    .sort((a, b) => a.vence.localeCompare(b.vence) || b.saldo - a.saldo);
}

/** Alertas de vencimiento: totales por tramo de lo que hay por pagar. */
export async function alertasVencimiento(hoy: string) {
  const fs = await facturasPorPagar(hoy);
  return { ...resumenVencimientos(fs, hoy), total: fs.reduce((t, f) => t + f.saldo, 0), n: fs.length };
}

/** Retenciones practicadas en un mes (YYYY-MM): detalle y resumen por concepto. */
export async function retencionesDelMes(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  const desde = new Date(`${mes}-01T00:00:00-05:00`);
  const hasta = new Date(`${m === 12 ? a + 1 : a}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01T00:00:00-05:00`);
  const gs = await prisma.gasto.findMany({
    where: { estado: { not: "anulado" }, fecha_gasto: { gte: desde, lt: hasta }, OR: [{ retefuente: { gt: 0 } }, { reteica: { gt: 0 } }, { otras_retenciones: { gt: 0 } }] },
    include: { proveedor: { select: { nombre: true, nit_cedula: true } }, concepto_retefuente: { select: { nombre: true } }, concepto_reteica: { select: { nombre: true } } },
    orderBy: { fecha_gasto: "asc" },
  });
  const detalle = gs.map((g) => ({
    id: g.id, fecha: diaBogota(g.fecha_gasto), proveedor: g.proveedor?.nombre ?? "—", nit: g.proveedor?.nit_cedula ?? null, numero: g.numero_factura,
    base: g.base_gravable, retefuente: g.retefuente, conceptoRetefuente: g.concepto_retefuente?.nombre ?? (g.retefuente ? "SIN CONCEPTO" : null),
    reteica: g.reteica, conceptoReteica: g.concepto_reteica?.nombre ?? (g.reteica ? "SIN CONCEPTO" : null), otras: g.otras_retenciones,
  }));
  const resumen = resumenRetenciones(detalle.flatMap((d) => [
    { tipo: "retefuente" as const, concepto: d.conceptoRetefuente ?? "", base: d.base, valor: d.retefuente },
    { tipo: "reteica" as const, concepto: d.conceptoReteica ?? "", base: d.base, valor: d.reteica },
  ]));
  return {
    detalle, resumen,
    totalRetefuente: detalle.reduce((t, d) => t + d.retefuente, 0),
    totalReteica: detalle.reduce((t, d) => t + d.reteica, 0),
    totalOtras: detalle.reduce((t, d) => t + d.otras, 0),
  };
}
