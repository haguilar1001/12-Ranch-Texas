import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { sumarDias } from "@/lib/extras/extras";
import { aFecha } from "@/lib/extras/extras-bd";
import TrabajadoresClient from "./TrabajadoresClient";

export const dynamic = "force-dynamic";

// Trabajadores extra: datos de la persona y de su cuenta para el pago por transferencia.
export default async function TrabajadoresPage({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hace90 = aFecha(sumarDias(fechaBogota(), -90));
  const [personas, areas, cargos, recientes] = await Promise.all([
    prisma.empleado.findMany({ where: { vinculo: "extra" }, include: { area: { select: { nombre: true } }, cargo_extra: { select: { nombre: true } } }, orderBy: [{ activo: "desc" }, { nombre: "asc" }] }),
    prisma.areaTrabajo.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
    prisma.cargoExtra.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: [{ orden: "asc" }, { nombre: "asc" }] }),
    prisma.jornadaExtra.groupBy({ by: ["empleado_id"], where: { anulado: false, fecha: { gte: hace90 } }, _count: true, _max: { fecha: true } }),
  ]);
  const uso = new Map(recientes.map((r) => [r.empleado_id, { n: r._count, ultima: r._max.fecha?.toISOString().slice(0, 10) ?? null }]));
  return (
    <TrabajadoresClient
      ver={(await searchParams).ver ?? ""}
      areas={areas}
      cargos={cargos}
      personas={personas.map((p) => ({
        id: p.id, nombre: p.nombre, tipoDocumento: p.tipo_documento, documento: p.documento, telefono: p.telefono, municipio: p.municipio, direccion: p.direccion,
        areaId: p.area_id, area: p.area?.nombre ?? null, cargoExtraId: p.cargo_extra_id, cargo: p.cargo_extra?.nombre ?? null,
        bancoCodigo: p.banco_codigo, numeroCuenta: p.numero_cuenta, tipoTransaccion: p.tipo_transaccion, cuentaTitular: p.cuenta_titular,
        cuentaTitularDocumento: p.cuenta_titular_documento, observaciones: p.observaciones, activo: p.activo,
        jornadas90: uso.get(p.id)?.n ?? 0, ultima: uso.get(p.id)?.ultima ?? null,
      }))}
    />
  );
}
