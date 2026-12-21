"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { anularEntrega, cambiarVencimiento } from "../../../actions";

// Acciones de una entrega: solo se muestran si todavía se pueden hacer (no anulada, no cerrada;
// anular además exige que no haya bonos redimidos). El servidor vuelve a validarlo todo.
export default function AccionesEntrega({ entregaId, vence, fechaEntrega, puedeAnular }: { entregaId: string; vence: string; fechaEntrega: string; puedeAnular: boolean }) {
  const router = useRouter();
  const [panel, setPanel] = useState<"anular" | "vence" | null>(null);
  const [motivo, setMotivo] = useState("");
  const [nueva, setNueva] = useState(vence);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const campo = "rounded border px-2 py-1 text-sm";

  async function enviar() {
    setOcupado(true);
    const r = panel === "anular" ? await anularEntrega(entregaId, motivo) : await cambiarVencimiento(entregaId, nueva, motivo);
    setOcupado(false);
    if (r.ok) { setPanel(null); setMotivo(""); setMsg(null); router.refresh(); }
    else setMsg(r.error ?? "Error");
  }

  return (
    <div className="mt-2 text-sm">
      <div className="flex gap-3">
        <button className="underline" onClick={() => { setPanel(panel === "vence" ? null : "vence"); setMsg(null); }}>Cambiar vencimiento</button>
        {puedeAnular && <button className="text-red-700 underline" onClick={() => { setPanel(panel === "anular" ? null : "anular"); setMsg(null); }}>Anular entrega</button>}
      </div>
      {panel && (
        <div className="mt-2 flex flex-wrap items-end gap-2 rounded bg-ranch-marron/5 p-2">
          {panel === "vence" && <label>Nueva fecha<br /><input type="date" min={fechaEntrega} className={campo} value={nueva} onChange={(e) => setNueva(e.target.value)} /></label>}
          <label className="grow">Motivo<br /><input className={`${campo} w-full`} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
          <button disabled={ocupado} onClick={enviar} className="rounded bg-ranch-marron px-3 py-1 font-bold text-ranch-crema disabled:opacity-50">{panel === "anular" ? "Confirmar anulación" : "Guardar vencimiento"}</button>
        </div>
      )}
      {msg && <p className="mt-1 text-red-800">{msg}</p>}
    </div>
  );
}
