"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { guardarConcepto, guardarUvt } from "../actions";
import { tarifaTexto } from "@/lib/cxp/cxp";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import { formatearNumero } from "@/lib/dinero/numero";

interface Concepto { id: string; tipo: "retefuente" | "reteica"; nombre: string; tarifaPbs: number; baseMinimaUvt: number; orden: number; activo: boolean }

// Configuración de retenciones: valor de la UVT y conceptos con su tarifa y base mínima.
export default function RetencionesClient({ admin, anio, uvt, uvtReferencia, conceptos }: {
  admin: boolean; anio: number; uvt: number; uvtReferencia: { anio: number; valor: number }; conceptos: Concepto[];
}) {
  const router = useRouter();
  const [valorUvt, setValorUvt] = useState(String(uvt || ""));
  const [editando, setEditando] = useState<string | null>(null);
  const [f, setF] = useState({ tipo: "retefuente" as Concepto["tipo"], nombre: "", tarifa: "", base: "0", orden: "0", activo: true });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const uvtVal = uvt || uvtReferencia.valor;

  function abrir(c?: Concepto) {
    setMsg(null);
    if (!c) { setF({ tipo: "retefuente", nombre: "", tarifa: "", base: "0", orden: "0", activo: true }); setEditando("nuevo"); return; }
    // Retefuente en %, reteICA en x mil (como lo dicen los acuerdos municipales).
    setF({ tipo: c.tipo, nombre: c.nombre, tarifa: String(c.tipo === "reteica" ? c.tarifaPbs / 10 : c.tarifaPbs / 100), base: String(c.baseMinimaUvt), orden: String(c.orden), activo: c.activo });
    setEditando(c.id);
  }

  async function guardar() {
    const t = Number(f.tarifa.replace(",", "."));
    const pbs = Math.round(f.tipo === "reteica" ? t * 10 : t * 100);
    const r = await guardarConcepto(editando === "nuevo" ? null : editando, { tipo: f.tipo, nombre: f.nombre, tarifaPbs: pbs, baseMinimaUvt: Number(f.base) || 0, orden: Number(f.orden) || 0, activo: f.activo });
    if (r.ok) { setEditando(null); setMsg({ ok: true, t: "Concepto guardado." }); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  async function guardarU() {
    const r = await guardarUvt(anio, parseCOP(valorUvt));
    setMsg(r.ok ? { ok: true, t: `UVT ${anio} guardada.` } : { ok: false, t: r.error ?? "Error" });
    if (r.ok) router.refresh();
  }

  const campo = "rounded border px-2 py-1 text-sm";
  return (
    <section className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
      <h2 className="font-bold text-ranch-marron">Configuración de retenciones</h2>
      <p className="mb-3 text-xs text-ranch-marron/60">
        Las tarifas y bases cambian por ley: revísalas con contabilidad. La app calcula la retención de cada factura con el concepto escogido; siempre se puede corregir a mano en la factura.
      </p>
      {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      <div className="mb-4 flex flex-wrap items-end gap-2">
        <label className="text-sm">Valor de la UVT {anio}<br />
          <input value={valorUvt ? formatearMiles(parseCOP(valorUvt)) : ""} onChange={(e) => setValorUvt(e.target.value)} disabled={!admin} inputMode="numeric" className={`${campo} w-32 text-right`} /></label>
        {admin && <button onClick={guardarU} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema">Guardar UVT</button>}
        {!uvt && <span className="text-xs text-red-700">⚠ Falta la UVT de {anio}{uvtReferencia.valor ? `: se usa la de ${uvtReferencia.anio} (${formatearCOP(uvtReferencia.valor)})` : ""}.</span>}
      </div>

      <table className="mb-3 w-full text-xs uppercase leading-tight whitespace-nowrap">
        <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Tipo</th><th>Concepto</th><th className="text-right">Tarifa</th><th className="text-right">Base mínima</th><th></th></tr></thead>
        <tbody>
          {conceptos.map((c) => (
            <tr key={c.id} className={`border-t border-ranch-marron/10 ${c.activo ? "" : "text-ranch-marron/40"}`}>
              <td className="py-0.5">{c.tipo === "retefuente" ? "Retefuente" : "ReteICA"}</td>
              <td>{c.nombre}{c.tipo === "reteica" && c.tarifaPbs === 0 && <span className="ml-1 text-xs text-red-700">⚠ sin tarifa</span>}</td>
              <td className="text-right">{c.tipo === "reteica" ? `${formatearNumero((c.tarifaPbs / 10), { max: 3 })} x mil` : tarifaTexto(c.tarifaPbs)}</td>
              <td className="text-right">{c.baseMinimaUvt ? `${c.baseMinimaUvt} UVT · ${formatearCOP(c.baseMinimaUvt * uvtVal)}` : "Sin base"}</td>
              <td className="text-right">{admin && <button onClick={() => abrir(c)} className="rounded border px-2 py-0.5 text-xs">Editar</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {admin && !editando && <button onClick={() => abrir()} className="rounded-lg border border-ranch-marron/30 px-4 py-1.5 text-sm">+ Nuevo concepto</button>}
      {admin && editando && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl bg-ranch-crema/50 p-3">
          <label className="text-xs">Tipo<br />
            <select value={f.tipo} onChange={(e) => setF((p) => ({ ...p, tipo: e.target.value as Concepto["tipo"] }))} className={campo}>
              <option value="retefuente">Retefuente</option><option value="reteica">ReteICA</option>
            </select></label>
          <label className="text-xs">Nombre<br /><input value={f.nombre} onChange={(e) => setF((p) => ({ ...p, nombre: e.target.value }))} className={`${campo} w-72`} /></label>
          <label className="text-xs">Tarifa ({f.tipo === "reteica" ? "x mil" : "%"})<br /><input value={f.tarifa} onChange={(e) => setF((p) => ({ ...p, tarifa: e.target.value }))} inputMode="decimal" className={`${campo} w-20 text-right`} /></label>
          <label className="text-xs">Base mínima (UVT)<br /><input value={f.base} onChange={(e) => setF((p) => ({ ...p, base: e.target.value }))} inputMode="numeric" className={`${campo} w-20 text-right`} /></label>
          <label className="text-xs">Orden<br /><input value={f.orden} onChange={(e) => setF((p) => ({ ...p, orden: e.target.value }))} inputMode="numeric" className={`${campo} w-16`} /></label>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={f.activo} onChange={(e) => setF((p) => ({ ...p, activo: e.target.checked }))} />Activo</label>
          <button onClick={guardar} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema">Guardar</button>
          <button onClick={() => setEditando(null)} className="rounded-lg border px-3 py-1.5 text-sm">Cancelar</button>
        </div>
      )}
    </section>
  );
}
