import { prisma } from "./db";
import { indicadoresVentas } from "./reportes/ventas";
import { comparativoAnual, ventaPorProductoMes } from "./reportes/comparativo";
import { ventasOtrasDelParque } from "./reportes/ventas-otras";
import { inicioDelDiaOperativo, fechaBogota } from "./tiempo";
import { alertasEquipos } from "./equipos/mantenimiento";
import { consumoBaseDiario } from "./animales/racion";
import { formatearBase } from "./animales/unidades";
import { estadoStock } from "./granja/insumos";

// Datos de las pestañas del Inicio (Taquilla, Ventas, Egresos, Equipos, Granja). Cada función trae
// solo lo de su tablero; la pestaña General sigue saliendo de lib/inicio.ts.

const inicioMes = (hoy: string) => new Date(`${hoy.slice(0, 7)}-01T00:00:00-05:00`);
const finMes = (hoy: string) => {
  const [a, m] = hoy.split("-").map(Number);
  return new Date(`${m === 12 ? a + 1 : a}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01T00:00:00-05:00`);
};

// ------------------------------------------------------------------ Taquilla (hoy)

export async function tableroTaquilla() {
  const desde = inicioDelDiaOperativo();
  const hasta = new Date(desde.getTime() + 86_400_000);
  const [ventas, turnos, egresosCaja] = await Promise.all([
    indicadoresVentas(desde, hasta, {}),
    prisma.turnoCaja.findMany({
      where: { estado: { in: ["abierto", "reabierto"] } },
      include: { caja: { select: { nombre: true, es_prueba: true } }, usuario: { select: { nombre: true } }, _count: { select: { ventas: true } } },
      orderBy: { abierto_en: "asc" },
    }),
    prisma.movimientoCaja.aggregate({ where: { tipo: "egreso", creado_en: { gte: desde, lt: hasta } }, _sum: { monto: true }, _count: true }),
  ]);
  return {
    ventas,
    turnos: turnos.filter((t) => !t.caja.es_prueba).map((t) => ({ caja: t.caja.nombre, cajero: t.usuario.nombre, desde: t.abierto_en.toISOString(), ventas: t._count.ventas })),
    egresosCaja: { total: egresosCaja._sum.monto ?? 0, n: egresosCaja._count },
  };
}

// ------------------------------------------------------------------ Ventas (mes en curso)

export async function tableroVentas() {
  const hoy = fechaBogota();
  const anio = Number(hoy.slice(0, 4));
  const mes = Number(hoy.slice(5, 7));
  const [taquilla, otras, comp, productos] = await Promise.all([
    indicadoresVentas(inicioMes(hoy), finMes(hoy), {}),
    ventasOtrasDelParque(inicioMes(hoy), finMes(hoy)),
    comparativoAnual(anio),
    ventaPorProductoMes(anio),
  ]);
  return {
    anio, mes, taquilla, otras, comp,
    porProducto: productos.filas.map((f) => ({ producto: f.producto, valor: f.meses[mes - 1] ?? 0 })).filter((f) => f.valor > 0).sort((a, b) => b.valor - a.valor),
  };
}

// ------------------------------------------------------------------ Egresos (mes en curso)

export async function tableroEgresos() {
  const hoy = fechaBogota();
  const desde = inicioMes(hoy), hasta = finMes(hoy);
  const [gastos, pendientes, caja, rubros] = await Promise.all([
    prisma.gasto.findMany({
      where: { estado: { not: "anulado" }, fecha_gasto: { gte: desde, lt: hasta } },
      select: { id: true, total: true, descripcion: true, fecha_gasto: true, estado: true, rubro_gasto_id: true, proveedor: { select: { nombre: true } } },
      orderBy: { fecha_gasto: "desc" },
    }),
    prisma.gasto.aggregate({ where: { estado: "pendiente" }, _sum: { total: true }, _count: true }),
    prisma.movimientoCaja.aggregate({ where: { tipo: "egreso", creado_en: { gte: desde, lt: hasta } }, _sum: { monto: true }, _count: true }),
    prisma.rubroGasto.findMany({ select: { id: true, nombre: true, padre_id: true } }),
  ]);
  // Cada gasto se agrupa por su GRUPO (primer nivel del plan de rubros).
  const mapa = new Map(rubros.map((r) => [r.id, r]));
  const grupoDe = (id: string) => { let r = mapa.get(id); for (let i = 0; r?.padre_id && i < 5; i++) r = mapa.get(r.padre_id); return r?.nombre ?? "SIN RUBRO"; };
  const porGrupo = new Map<string, number>();
  for (const g of gastos) porGrupo.set(grupoDe(g.rubro_gasto_id), (porGrupo.get(grupoDe(g.rubro_gasto_id)) ?? 0) + g.total);
  return {
    total: gastos.reduce((t, g) => t + g.total, 0),
    n: gastos.length,
    porGrupo: [...porGrupo].map(([grupo, valor]) => ({ grupo, valor })).sort((a, b) => b.valor - a.valor),
    pendientes: { total: pendientes._sum.total ?? 0, n: pendientes._count },
    caja: { total: caja._sum.monto ?? 0, n: caja._count },
    ultimos: gastos.slice(0, 8).map((g) => ({ id: g.id, fecha: fechaBogota(g.fecha_gasto), descripcion: g.descripcion, proveedor: g.proveedor?.nombre ?? null, total: g.total, estado: g.estado })),
  };
}

// ------------------------------------------------------------------ Equipos

export async function tableroEquipos() {
  const [alertas, porEstado, fallas] = await Promise.all([
    alertasEquipos(),
    prisma.equipo.groupBy({ by: ["estado"], where: { activo: true, cantidad: { gt: 0 } }, _count: true }),
    prisma.reporteFalla.findMany({
      where: { estado: { in: ["abierta", "en_atencion"] } }, orderBy: { creado_en: "desc" }, take: 8,
      select: { id: true, descripcion: true, prioridad: true, estado: true, equipo_detenido: true, creado_en: true, equipo: { select: { nombre: true } } },
    }),
  ]);
  return {
    alertas: alertas.slice(0, 10),
    porEstado: Object.fromEntries(porEstado.map((e) => [e.estado, e._count])) as Record<string, number>,
    fallas: fallas.map((f) => ({ id: f.id, equipo: f.equipo.nombre, descripcion: f.descripcion, prioridad: f.prioridad, estado: f.estado, detenido: f.equipo_detenido, fecha: fechaBogota(f.creado_en) })),
  };
}

// ------------------------------------------------------------------ Granja

export async function tableroGranja() {
  const hoy = fechaBogota();
  const mesUTC = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 1, 1));
  const [animales, alimentos, raciones, productos, produccionMes, insumos, tratamientos, fumigaciones] = await Promise.all([
    prisma.animal.findMany({ where: { activo: true }, select: { estado: true, cantidad: true, categoria_id: true } }),
    prisma.alimento.findMany({ where: { activo: true } }),
    prisma.racion.findMany({ where: { activo: true }, include: { animal: { select: { cantidad: true } } } }),
    prisma.productoGranja.findMany({ where: { activo: true }, select: { id: true, nombre: true, unidad: true, existencia: true } }),
    prisma.movimientoProducto.groupBy({ by: ["producto_id", "tipo"], where: { anulado: false, fecha: { gte: mesUTC } }, _sum: { cantidad: true, valor: true } }),
    prisma.insumoGranja.findMany({ where: { activo: true }, select: { nombre: true, existencia: true, stock_minimo: true, unidad: true } }),
    prisma.tratamiento.findMany({ where: { estado: "en_curso" }, select: { id: true, diagnostico: true, proxima_revision: true, animal: { select: { nombre: true } } } }),
    prisma.fumigacion.count({ where: { estado: "registrada", fecha: { gte: inicioMes(hoy) } } }),
  ]);

  const porEstado: Record<string, number> = {};
  const porCat = new Map<string, number>();
  for (const a of animales) {
    porEstado[a.estado] = (porEstado[a.estado] ?? 0) + a.cantidad;
    porCat.set(a.categoria_id, (porCat.get(a.categoria_id) ?? 0) + a.cantidad);
  }
  // Para cuántos días alcanza cada alimento con las dietas activas.
  const consumo = new Map<string, number>();
  const alimentoDe = new Map(alimentos.map((a) => [a.id, a]));
  for (const r of raciones) {
    const al = alimentoDe.get(r.alimento_id);
    if (!al) continue;
    const cabezas = r.animal ? r.animal.cantidad : porCat.get(r.categoria_animal_id ?? "") ?? 0;
    consumo.set(r.alimento_id, (consumo.get(r.alimento_id) ?? 0) + (consumoBaseDiario({ cantidad: r.cantidad, unidad: r.unidad, modo: r.modo, frecuencia: r.frecuencia }, cabezas, al) ?? 0));
  }
  const autonomia = alimentos
    .filter((a) => (consumo.get(a.id) ?? 0) > 0)
    .map((a) => ({ nombre: a.nombre, existencia: formatearBase(a.existencia_base ?? 0, a), dias: Math.max(0, Math.floor((a.existencia_base ?? 0) / consumo.get(a.id)!)) }))
    .sort((a, b) => a.dias - b.dias)
    .slice(0, 8);

  const prodMes = (id: string, tipo: string) => Number(produccionMes.find((x) => x.producto_id === id && x.tipo === tipo)?._sum.cantidad ?? 0);
  const ventasGranjaMes = produccionMes.filter((x) => x.tipo === "venta").reduce((t, x) => t + (x._sum.valor ?? 0), 0);
  const faltan = insumos.filter((i) => estadoStock(Number(i.existencia), i.stock_minimo === null ? null : Number(i.stock_minimo)) !== "disponible");

  return {
    porEstado,
    autonomia,
    productos: productos.map((p) => ({ nombre: p.nombre, unidad: p.unidad, existencia: Number(p.existencia), producidoMes: prodMes(p.id, "produccion"), vendidoMes: prodMes(p.id, "venta"), donadoMes: prodMes(p.id, "donacion") })),
    ventasGranjaMes,
    insumos: { agotados: faltan.filter((i) => Number(i.existencia) <= 0).length, bajos: faltan.filter((i) => Number(i.existencia) > 0).length, lista: faltan.slice(0, 8).map((i) => i.nombre) },
    tratamientos: tratamientos.map((t) => ({ id: t.id, animal: t.animal.nombre, diagnostico: t.diagnostico, proxima: t.proxima_revision?.toISOString().slice(0, 10) ?? null })),
    fumigacionesMes: fumigaciones,
    hoy,
  };
}
