import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { festivo, tipoDia, valorJornada, lunesDe } from "@/lib/extras/extras";
import { jornadasEntre, tarifasPorCargo, aFecha } from "@/lib/extras/extras-bd";
import JornadasClient from "./JornadasClient";

export const dynamic = "force-dynamic";

// Jornadas de extras de un día: quién trabajó y en qué cargo.
export default async function JornadasPage({ searchParams }: { searchParams: Promise<{ fecha?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha ?? "") && sp.fecha! <= hoy ? sp.fecha! : hoy;
  const [jornadas, personas, cargos, areas, tarifas, liq] = await Promise.all([
    jornadasEntre(fecha, fecha),
    prisma.empleado.findMany({ where: { vinculo: "extra", activo: true }, select: { id: true, nombre: true, documento: true, area_id: true, cargo_extra_id: true }, orderBy: { nombre: "asc" } }),
    prisma.cargoExtra.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: [{ orden: "asc" }, { nombre: "asc" }] }),
    prisma.areaTrabajo.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
    tarifasPorCargo(),
    prisma.liquidacionExtras.findFirst({ where: { desde: aFecha(lunesDe(fecha)), estado: { not: "anulada" } }, select: { estado: true } }),
  ]);
  return (
    <JornadasClient
      hoy={hoy}
      fecha={fecha}
      festivo={festivo(fecha)}
      tipo={tipoDia(fecha)}
      cerrada={liq?.estado ?? null}
      jornadas={jornadas}
      personas={personas.map((p) => ({ id: p.id, nombre: p.nombre, documento: p.documento, areaId: p.area_id, cargoId: p.cargo_extra_id }))}
      cargos={cargos.map((c) => ({ ...c, valor: valorJornada(tarifas.get(c.id) ?? [], fecha)?.valor ?? null }))}
      areas={areas}
    />
  );
}
