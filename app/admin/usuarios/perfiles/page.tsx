import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import PerfilesClient from "./PerfilesClient";

export const dynamic = "force-dynamic";

export default async function PerfilesPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "administrador")) return <main className="p-6"><p className="rounded bg-red-50 px-4 py-3 text-red-700">Solo los administradores pueden gestionar perfiles.</p></main>;
  const sp = await searchParams;
  const perfiles = await prisma.perfil.findMany({
    orderBy: [{ activo: "desc" }, { nombre: "asc" }],
    include: { usuarios: { where: { activo: true }, select: { nombre: true }, orderBy: { nombre: "asc" } } },
  });
  return (
    <PerfilesClient
      inicial={sp.id ?? perfiles[0]?.id ?? null}
      perfiles={perfiles.map((p) => ({ id: p.id, nombre: p.nombre, descripcion: p.descripcion ?? "", nivel: p.nivel, opciones: p.opciones, activo: p.activo, usuarios: p.usuarios.map((u) => u.nombre) }))}
    />
  );
}
