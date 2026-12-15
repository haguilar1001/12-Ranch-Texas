"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { guardarTarifa, activarCargo, guardarParametrosExtras, guardarCentroCosto } from "../actions";
import type { Tarifa } from "@/lib/extras/extras";
import type { ClaveExtras } from "@/lib/extras/extras-bd";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";

interface Cargo { id: string; nombre: string; activo: boolean; vigente: Tarifa | null; proxima: Tarifa | null; historial: number }

const ETIQUETAS: [ClaveExtras, string][] = [
  ["extras_nit_pagador", "NIT pagador (archivo Bancolombia)"], ["extras_cuenta_debito", "Cuenta a debitar"], ["extras_tipo_cuenta_debito", "Tipo de cuenta a debitar (S ahorros, D corriente)"],
  ["extras_tipo_pago", "Tipo de pago PAB"], ["extras_empresa", "Empresa en los planos"], ["extras_consecutivo_p3", "Siguiente P-3 (causado)"],
  ["extras_consecutivo_l15", "Siguiente L-15 (pago)"], ["extras_cuenta_gasto", "Cuenta del gasto"], ["extras_cuenta_pasivo", "Cuenta por pagar"], ["extras_cuenta_banco", "Cuenta del banco"],
];

export default function ConfigClient({ admin, hoy, params, areas, cargos }: {
  admin: boolean; hoy: string; params: Record<ClaveExtras, string>; areas: { id: string; nombre: string; centro: number | null }[]; cargos: Cargo[];
}) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [t, setT] = useState({ nombre: "", ord: "", dom: "", desde: hoy });
  const [p, setP] = useState(params);

  async function correr(x: Promise<{ ok: boolean; error?: string; n?: number }>, ok: (n?: number) => string) {
    const r = await x;
    if (r.ok) { setMsg({ ok: true, t: ok(r.n) }); setEditando(null); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }
  function abrir(c?: Cargo) {
    setMsg(null);
    setT({ nombre: c?.nombre ?? "", ord: String(c?.vigente?.ordinario ?? ""), dom: String(c?.vigente?.domingoFestivo ?? ""), desde: hoy });
    setEditando(c?.id ?? "nuevo");
  }
  const campo = "rounded border px-2 py-1 text-sm";

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Extras · tarifas y configuración</h1>
        <Link href="/admin/personal/extras" className="text-sm text-ranch-marron underline">← Semana de extras</Link>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">Cada cargo tiene tarifa ordinaria y de domingo/festivo. Un cambio de tarifa rige desde la fecha que digas: las semanas ya liquidadas no cambian.{!admin && " Solo un administrador puede modificar."}</p>
      {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      <section className="mb-5 rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
        <div className="mb-2 flex items-center justify-between"><h2 className="font-bold text-ranch-marron">Cargos y tarifas</h2>{admin && <button onClick={() => abrir()} className="rounded-lg bg-ranch-marron px-3 py-1 text-sm font-semibold text-ranch-crema">+ Nuevo cargo</button>}</div>
        {editando && (
          <div className="mb-3 flex flex-wrap items-end gap-2 rounded-xl bg-ranch-crema/60 p-3">
            {editando === "nuevo" ? <label className="text-xs">Cargo<br /><input value={t.nombre} onChange={(e) => setT({ ...t, nombre: e.target.value })} className={campo} /></label> : <b className="pb-1 text-sm">{t.nombre}</b>}
            <label className="text-xs">Ordinario<br /><input value={t.ord ? formatearMiles(parseCOP(t.ord)) : ""} onChange={(e) => setT({ ...t, ord: e.target.value })} inputMode="numeric" className={`${campo} w-28 text-right`} /></label>
            <label className="text-xs">Domingo / festivo<br /><input value={t.dom ? formatearMiles(parseCOP(t.dom)) : ""} onChange={(e) => setT({ ...t, dom: e.target.value })} inputMode="numeric" className={`${campo} w-28 text-right`} /></label>
            <label className="text-xs">Rige desde<br /><input type="date" value={t.desde} onChange={(e) => setT({ ...t, desde: e.target.value })} className={campo} /></label>
            <button onClick={() => correr(guardarTarifa(editando === "nuevo" ? null : editando, t.nombre, parseCOP(t.ord), parseCOP(t.dom), t.desde), (n) => `Tarifa guardada${n ? `; ${n} jornada(s) abiertas recalculadas` : ""}.`)} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema">Guardar</button>
            <button onClick={() => setEditando(null)} className="rounded-lg border px-3 py-1.5 text-sm">Cancelar</button>
          </div>
        )}
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Cargo</th><th className="text-right">Ordinario</th><th className="text-right">Domingo / festivo</th><th>Vigente desde</th><th></th></tr></thead>
          <tbody>
            {cargos.map((c) => (
              <tr key={c.id} className={`border-t border-ranch-marron/10 ${c.activo ? "" : "text-ranch-marron/40"}`}>
                <td className="py-0.5">{c.nombre}{!c.activo && " (inactivo)"}{c.proxima && <span className="ml-2 text-xs text-ranch-verde">Desde {c.proxima.vigenteDesde}: {formatearCOP(c.proxima.ordinario)} / {formatearCOP(c.proxima.domingoFestivo)}</span>}</td>
                <td className="text-right">{c.vigente ? formatearCOP(c.vigente.ordinario) : "—"}</td>
                <td className="text-right">{c.vigente ? formatearCOP(c.vigente.domingoFestivo) : "—"}</td>
                <td className="text-xs">{c.vigente?.vigenteDesde ?? "—"}{c.historial > 1 && <span className="text-ranch-marron/50"> · {c.historial} tarifas</span>}</td>
                <td className="whitespace-nowrap text-right">{admin && <><button onClick={() => abrir(c)} className="mr-1 rounded border px-2 py-0.5 text-xs">Cambiar tarifa</button><button onClick={() => correr(activarCargo(c.id, !c.activo), () => "Listo.")} className="rounded border px-2 py-0.5 text-xs">{c.activo ? "Inactivar" : "Activar"}</button></>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-ranch-marron/50">El festivo lo pone el calendario de Colombia: ya no hace falta el cargo &quot;FESTIVO&quot; del Excel (queda inactivo para la historia).</p>
      </section>

      <section className="mb-5 rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
        <h2 className="mb-2 font-bold text-ranch-marron">Pago a Bancolombia y planos contables</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {ETIQUETAS.map(([k, l]) => (
            <label key={k} className="text-xs">{l}<input value={p[k]} disabled={!admin} onChange={(e) => setP({ ...p, [k]: e.target.value })} className={`${campo} w-full`} /></label>
          ))}
        </div>
        {admin && <div className="mt-3 flex justify-end"><button onClick={() => correr(guardarParametrosExtras(p), () => "Parámetros guardados.")} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema">Guardar</button></div>}
        <p className="mt-2 text-xs text-ranch-marron/50">Los planos salen a nombre de la empresa de arriba. Revisa con contabilidad que el NIT pagador y la empresa correspondan a quien paga los extras.</p>
      </section>

      <section className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
        <h2 className="mb-2 font-bold text-ranch-marron">Centro de costo de cada área (para los planos)</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {areas.map((a) => (
            <label key={a.id} className="flex items-center justify-between gap-2 rounded border border-ranch-marron/10 px-2 py-1 text-sm">{a.nombre}
              <input defaultValue={a.centro ?? ""} disabled={!admin} inputMode="numeric" onBlur={(e) => { const v = e.target.value.trim(); if (String(a.centro ?? "") !== v) correr(guardarCentroCosto(a.id, v ? Number(v) : null), () => `Centro de ${a.nombre} guardado.`); }} className="w-16 rounded border px-1 py-0.5 text-right" />
            </label>
          ))}
        </div>
      </section>
    </main>
  );
}
