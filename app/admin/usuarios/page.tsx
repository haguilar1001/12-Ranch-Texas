import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { formatearFechaHoraBogota } from "@/lib/tiempo";
import UsuariosClient from "./UsuariosClient";

export const dynamic = "force-dynamic";

export default async function UsuariosPage() {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "administrador")) {
    return <main className="p-6"><p className="rounded bg-red-50 px-4 py-3 text-red-700">Solo los administradores pueden gestionar usuarios.</p></main>;
  }

  const [usuarios, perfiles] = await Promise.all([
    prisma.usuario.findMany({
      orderBy: [{ activo: "desc" }, { nombre: "asc" }],
      select: { id: true, nombre: true, usuario: true, rol: true, perfil_id: true, activo: true, ultimo_ingreso: true },
    }),
    prisma.perfil.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, descripcion: true, nivel: true, opciones: true } }),
  ]);

  return (
    <UsuariosClient
      miId={s.id}
      perfiles={perfiles.map((p) => ({ id: p.id, nombre: p.nombre, desc: p.descripcion ?? "", nivel: p.nivel, opciones: p.opciones.length }))}
      usuarios={usuarios.map((u) => ({
        id: u.id, nombre: u.nombre, usuario: u.usuario, rol: u.rol, perfilId: u.perfil_id, activo: u.activo,
        ultimo: u.ultimo_ingreso ? formatearFechaHoraBogota(u.ultimo_ingreso) : "—",
      }))}
    />
  );
}
