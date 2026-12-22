import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { qrsPorEnviar } from "@/lib/bonos/qr-bd";
import { pdfBonos } from "@/lib/bonos/qr-pdf";

// PDF con los QR sin usar de una entrega (un bono por página).
export async function GET(_req: Request, { params }: { params: Promise<{ entregaId: string }> }) {
  const s = await obtenerSesion();
  if (!s || !tieneRol(s.rol, "supervisor")) return new Response("No autorizado", { status: 401 });
  const e = await qrsPorEnviar((await params).entregaId);
  if (!e || e.bonos.length === 0) return new Response("Esta entrega no tiene QR por usar.", { status: 404 });
  return new Response(Buffer.from(await pdfBonos(e)), {
    headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="bonos-lote-${e.lote}-entrega-${e.numero}.pdf"`, "cache-control": "no-store" },
  });
}
