import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { catalogoPaquetes } from "@/lib/bonos/bonos-bd";
import NuevaEntregaClient from "./NuevaEntregaClient";

export const dynamic = "force-dynamic";

export default async function NuevaEntregaPage() {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const [empresas, paquetes, lotes] = await Promise.all([
    prisma.clienteCredito.findMany({ where: { activo: true }, select: { id: true, nombre: true, nit: true }, orderBy: { nombre: "asc" } }),
    catalogoPaquetes(hoy, true, tieneRol(s.rol, "administrador")),
    prisma.loteBono.findMany({ select: { anio: true, numero: true, cliente_id: true }, orderBy: { numero: "desc" } }),
  ]);
  return <NuevaEntregaClient hoy={hoy} empresas={empresas} lotes={lotes.map((l) => ({ anio: l.anio, numero: l.numero, clienteId: l.cliente_id }))} paquetes={paquetes.map((p) => ({ id: p.id, nombre: p.nombre, historial: p.historial, deTaquilla: p.deTaquilla }))} />;
}
