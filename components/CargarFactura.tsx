"use client";

import { useRef, useState } from "react";
import { leerFactura } from "@/app/admin/facturas/actions";
import type { ResultadoLectura } from "@/lib/facturas/leer-bd";
import { formatearCOP } from "@/lib/dinero/cop";

// Botón "Cargar factura": sube el ZIP/XML de la factura electrónica, un PDF o una foto, y entrega
// lo leído para llenar el formulario. Las fotos se reducen en el celular antes de subirlas
// (2000 px, suficiente para leer los números).

const LADO = 2000;

async function reducirFoto(f: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic|heif)/.test(f.type) || f.size < 600_000) return f;
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
    const k = Math.min(1, LADO / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.85));
    return blob ? new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
  } catch {
    return f;
  } finally { URL.revokeObjectURL(url); }
}

export default function CargarFactura({ onLeida }: { onLeida: (r: ResultadoLectura) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [estado, setEstado] = useState<{ t: "leyendo"; ia: boolean } | { t: "error"; msg: string } | { t: "ok"; r: ResultadoLectura } | null>(null);

  async function subir(f: File | undefined) {
    if (!f) return;
    const ia = !/\.(zip|xml)$/i.test(f.name);
    setEstado({ t: "leyendo", ia });
    const fd = new FormData();
    fd.append("archivo", await reducirFoto(f));
    const r = await leerFactura(fd).catch(() => ({ ok: false as const, error: "No se pudo enviar el archivo. Revisa la conexión." }));
    if (ref.current) ref.current.value = "";
    if (!r.ok) { setEstado({ t: "error", msg: r.error }); return; }
    setEstado({ t: "ok", r });
    onLeida(r);
  }

  const r = estado?.t === "ok" ? estado.r : null;
  return (
    <div className="mb-3 rounded-xl border-2 border-dashed border-ranch-dorado/60 bg-ranch-crema/40 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => ref.current?.click()} disabled={estado?.t === "leyendo"} className="rounded-lg bg-ranch-dorado px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          📄 Cargar factura
        </button>
        <input ref={ref} type="file" accept=".zip,.xml,.pdf,image/*" className="hidden" onChange={(e) => subir(e.target.files?.[0])} />
        <span className="text-xs text-ranch-marron/60">
          ZIP o XML de la factura electrónica (datos exactos), o PDF / foto (la lee la IA y hay que revisarla).
        </span>
      </div>

      {estado?.t === "leyendo" && <p className="mt-2 text-sm text-ranch-marron">⏳ Leyendo la factura{estado.ia ? "… con IA puede tardar unos 20 segundos" : "…"}</p>}
      {estado?.t === "error" && <p className="mt-2 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{estado.msg}</p>}
      {r && (
        <div className="mt-2 space-y-1 text-sm">
          <p>
            {r.factura.fuente === "xml"
              ? <span className="rounded bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">✓ Factura electrónica: datos exactos</span>
              : <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Leída con IA: revisa los valores antes de registrar</span>}
            {" "}<b>{r.factura.proveedor.nombre}</b>{r.factura.numero ? ` · ${r.factura.numero}` : ""} · {r.factura.lineas.length} línea{r.factura.lineas.length === 1 ? "" : "s"} · total <b>{formatearCOP(r.factura.total)}</b>
            {" · "}<a href={`/admin/facturas/archivo/${r.archivoId}`} target="_blank" rel="noreferrer" className="underline">ver soporte</a>
          </p>
          {!r.proveedor && <p className="text-xs text-ranch-marron/70">Proveedor nuevo{r.factura.proveedor.nit ? ` (NIT ${r.factura.proveedor.nit})` : ""}: se crea al registrar.</p>}
          {r.duplicada && <p className="rounded bg-red-50 px-3 py-1.5 text-sm font-semibold text-red-700">⚠️ {r.duplicada}</p>}
          {r.factura.avisos.map((a, i) => <p key={i} className="rounded bg-amber-50 px-3 py-1 text-xs text-amber-800">⚠️ {a}</p>)}
        </div>
      )}
    </div>
  );
}
