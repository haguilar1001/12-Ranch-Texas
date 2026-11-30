import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { rubrosParaEscoger } from "@/lib/catalogos/rubros-bd";
import { MARCA_RAPIDO, rubroSugerido } from "@/lib/gastos/rapido";
import RapidoClient from "./RapidoClient";

export const dynamic = "force-dynamic";

// Gasto rápido de contado: planilla para digitar muchos gastos pequeños seguidos.
export default async function GastoRapidoPage({ searchParams }: { searchParams: Promise<{ fecha?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha ?? "") && sp.fecha! <= hoy ? sp.fecha! : hoy;
  const desde = new Date(`${fecha}T00:00:00-05:00`), hasta = new Date(desde.getTime() + 86_400_000);
  const [rubros, proveedores, cuentas, areas, historial, delDia] = await Promise.all([
    rubrosParaEscoger(),
    prisma.proveedor.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
    prisma.cuentaTesoreria.findMany({ where: { activo: true }, select: { id: true, nombre: true, tipo: true, fecha_inicial: true }, orderBy: [{ orden: "asc" }, { nombre: "asc" }] }),
    prisma.areaTrabajo.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
    prisma.gasto.groupBy({ by: ["proveedor_id", "rubro_gasto_id"], where: { proveedor_id: { not: null }, estado: { not: "anulado" } }, _count: true }),
    prisma.gasto.findMany({
      where: { soporte_archivo: MARCA_RAPIDO, fecha_gasto: { gte: desde, lt: hasta } },
      include: { rubro: { select: { nombre: true } }, proveedor: { select: { nombre: true } }, pagos: { where: { anulado: false }, select: { cuenta: { select: { nombre: true } } } } },
      orderBy: { creado_en: "desc" },
    }),
  ]);
  const nombreProv = new Map(proveedores.map((p) => [p.id, p.nombre]));
  const sugeridos = rubroSugerido(historial.filter((h) => nombreProv.has(h.proveedor_id!)).map((h) => ({ tercero: nombreProv.get(h.proveedor_id!)!, rubroId: h.rubro_gasto_id, n: h._count })));
  return (
    <RapidoClient
      hoy={hoy}
      fecha={fecha}
      rubros={rubros}
      proveedores={proveedores.map((p) => p.nombre)}
      sugeridos={sugeridos}
      areas={areas}
      cuentas={cuentas.map((c) => ({ id: c.id, nombre: c.nombre, tipo: c.tipo, fechaInicial: c.fecha_inicial.toISOString().slice(0, 10) }))}
      delDia={delDia.map((g) => ({ id: g.id, descripcion: g.descripcion, rubro: g.rubro.nombre, tercero: g.proveedor?.nombre ?? null, valor: g.total, estado: g.estado, cuenta: g.pagos[0]?.cuenta.nombre ?? null }))}
    />
  );
}
