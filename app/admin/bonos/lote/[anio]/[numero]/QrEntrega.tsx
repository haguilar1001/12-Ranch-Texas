"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { enviarQrs, generarQrs } from "../../../actions";
import { formatearMiles } from "@/lib/dinero/cop";

// QR de una entrega: generarlos (si no se hizo al registrarla), descargarlos en PDF y enviarlos a la empresa.
export default function QrEntrega({ entregaId, qrs, saldo, correo, enviado }: {
  entregaId: string;
  /** QR creados y bonos con saldo de la entrega. */
  qrs: number; saldo: number;
  correo: string | null;
  enviado: string | null;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [para, setPara] = useState(correo ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function correr(accion: () => Promise<{ ok: boolean; error?: string; aviso?: string }>) {
    setOcupado(true); setMsg(null);
    try {
      const r = await accion();
      setMsg({ ok: r.ok, t: r.ok ? r.aviso ?? "Listo." : r.error ?? "No se pudo." });
      if (r.ok) { setAbierto(false); router.refresh(); }
    } catch {
      setMsg({ ok: false, t: "No hubo respuesta del servidor. Recarga la página y revisa antes de repetir." });
    } finally { setOcupado(false); }
  }

  return (
    <div className="mt-2 rounded-lg bg-ranch-dorado/10 p-2 text-sm">
      {qrs === 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>Sin QR: se redime por lote y fecha.</span>
          <button
            disabled={ocupado}
            onClick={() => { if (window.confirm(`Se crean ${formatearMiles(saldo)} QR, uno por bono. Desde ese momento esta entrega se redime SOLO escaneando: los bonos ya impresos sin QR no se reciben. ¿Continuar?`)) void correr(() => generarQrs(entregaId)); }}
            className="rounded bg-ranch-marron px-3 py-1 font-bold text-ranch-crema disabled:opacity-50"
          >{ocupado ? "Generando…" : "Generar QR"}</button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span><b>{formatearMiles(qrs)} QR</b> · {formatearMiles(saldo)} sin usar</span>
            {saldo > 0 && <a href={`/admin/bonos/qr/${entregaId}`} className="underline">Descargar PDF</a>}
            {saldo > 0 && <button className="underline" onClick={() => { setAbierto(!abierto); setMsg(null); }}>{enviado ? "Enviar otra vez" : "Enviar por correo"}</button>}
            {enviado && <span className="text-ranch-marron/60">{enviado}</span>}
          </div>
          {abierto && (
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <label className="grow">Correo de la empresa<br />
                <input type="email" className="w-full rounded border bg-white px-2 py-1" value={para} onChange={(e) => setPara(e.target.value)} />
              </label>
              <button disabled={ocupado || !para.trim()} onClick={() => void correr(() => enviarQrs(entregaId, para))} className="rounded bg-ranch-marron px-3 py-1 font-bold text-ranch-crema disabled:opacity-50">{ocupado ? "Enviando…" : `Enviar ${formatearMiles(saldo)} QR`}</button>
            </div>
          )}
        </>
      )}
      {msg && <p role="status" className={`mt-1 ${msg.ok ? "text-green-800" : "text-red-800"}`}>{msg.t}</p>}
    </div>
  );
}
