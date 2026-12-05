"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import FotosEvidencia from "@/components/FotosEvidencia";
import { agregarFotosEquipo, quitarFotoEquipo } from "../actions";

// Fotos del equipo en el inventario: galería, agregar varias a la vez (desde la cámara o la
// galería del celular) y quitar (baja lógica).

const MAX = 12;

export default function FotosEquipo({ equipoId, fotos }: { equipoId: string; fotos: string[] }) {
  const router = useRouter();
  const [nuevas, setNuevas] = useState<File[]>([]);
  const [clave, setClave] = useState(0); // reinicia el selector después de guardar
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [quitando, setQuitando] = useState<string | null>(null);
  const cupo = MAX - fotos.length;

  async function guardar() {
    const fd = new FormData();
    fd.set("equipo_id", equipoId);
    nuevas.forEach((f) => fd.append("fotos", f));
    setOcupado(true);
    const r = await agregarFotosEquipo(fd);
    setOcupado(false);
    setMsg({ ok: r.ok, t: r.ok ? r.aviso ?? "Fotos guardadas." : r.error ?? "Error" });
    if (r.ok) { setNuevas([]); setClave((k) => k + 1); router.refresh(); }
  }

  async function quitar(id: string) {
    setOcupado(true);
    const r = await quitarFotoEquipo(id);
    setOcupado(false);
    setQuitando(null);
    setMsg({ ok: r.ok, t: r.ok ? r.aviso ?? "Foto quitada." : r.error ?? "Error" });
    if (r.ok) router.refresh();
  }

  return (
    <div>
      {fotos.length === 0 ? <p className="mb-2 text-sm text-ranch-marron/50">Todavía no tiene fotos.</p> : (
        <div className="mb-3 flex flex-wrap gap-2">
          {fotos.map((id, i) => (
            <div key={id} className="relative">
              <a href={`/admin/equipos/foto/${id}`} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/admin/equipos/foto/${id}`} alt={`Foto ${i + 1}`} className="h-28 w-28 rounded-lg border border-ranch-marron/15 object-cover" />
              </a>
              {quitando === id ? (
                <span className="absolute inset-x-0 bottom-0 flex justify-center gap-1 rounded-b-lg bg-black/70 py-1 text-xs">
                  <button disabled={ocupado} onClick={() => quitar(id)} className="font-semibold text-red-300">Quitar</button>
                  <span className="text-white/50">·</span>
                  <button onClick={() => setQuitando(null)} className="text-white">No</button>
                </span>
              ) : (
                <button onClick={() => setQuitando(id)} aria-label="Quitar foto" title="Quitar foto" className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/60 text-xs text-white">✕</button>
              )}
            </div>
          ))}
        </div>
      )}
      {cupo > 0 ? (
        <div className="flex flex-wrap items-end gap-3">
          <FotosEvidencia key={clave} max={Math.min(cupo, 6)} onCambio={setNuevas} etiqueta={`Agregar fotos (caben ${cupo} más)`} />
          {nuevas.length > 0 && (
            <button disabled={ocupado} onClick={guardar} className="rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema disabled:opacity-50">
              {ocupado ? "Guardando…" : `Guardar ${nuevas.length} foto(s)`}
            </button>
          )}
        </div>
      ) : <p className="text-xs text-ranch-marron/60">Tiene el máximo de {MAX} fotos: quita alguna para agregar otra.</p>}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.t}</p>}
    </div>
  );
}
