import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";

// Foto de un equipo del inventario (sillas, frenos, herramientas…). La ve supervisor en adelante.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await obtenerSesion();
  if (!s || !tieneRol(s.rol, "supervisor")) return new Response("No autorizado", { status: 401 });
  const { id } = await params;
  const f = await prisma.fotoEquipo.findUnique({ where: { id }, select: { mime: true, contenido: true } });
  if (!f) return new Response("No existe", { status: 404 });
  return new Response(Buffer.from(f.contenido), { headers: { "Content-Type": f.mime, "Cache-Control": "private, max-age=86400" } });
}
