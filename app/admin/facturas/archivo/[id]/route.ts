import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";

// Soporte de una factura cargada (el PDF, la foto o el XML), para verlo desde el egreso.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await obtenerSesion();
  if (!s || !(tieneRol(s.rol, "consulta") || puedeOperarGranja(s.rol))) return new Response("No autorizado", { status: 401 });
  const { id } = await params;
  const f = await prisma.facturaArchivo.findUnique({ where: { id }, select: { nombre: true, mime: true, contenido: true } });
  if (!f) return new Response("No existe", { status: 404 });
  // PDF y fotos se ven en el navegador; el XML y el ZIP se descargan (no se abren en la página).
  const enLinea = f.mime === "application/pdf" || /^image\/(jpeg|png|webp)$/.test(f.mime);
  return new Response(Buffer.from(f.contenido), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": `${enLinea ? "inline" : "attachment"}; filename="${encodeURIComponent(f.nombre)}"`,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
