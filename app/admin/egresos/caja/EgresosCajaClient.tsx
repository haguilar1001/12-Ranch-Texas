"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatearCOP } from "@/lib/dinero/cop";
import { CLASES_EGRESO, ETIQUETA_CLASE, type ClaseEgreso } from "@/lib/caja/clase-egreso";
import { clasificarEgresoCaja } from "../actions";

interface Fila {
  id: string; numero: number | null; fecha: string; concepto: string; tercero: string | null; monto: number; caja: string; cajero: string;
  clase: string | null; rubroId: string | null; sugerida: ClaseEgreso | null; automatico: boolean;
}
const BOG = { timeZone: "America/Bogota" } as const;
const diaDe = (f: string) => new Date(f).toLocaleDateString("es-CO", { ...BOG, weekday: "short", day: "numeric" }).replace(".", "");
const horaDe = (f: string) => new Date(f).toLocaleTimeString("es-CO", { ...BOG, hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");
const COLOR: Record<string, string> = { recaudo: "bg-ranch-crema text-ranch-marron", gasto: "bg-red-50 text-red-700", devolucion: "bg-blue-50 text-blue-800", otro: "bg-gray-100 text-gray-700" };

export default function EgresosCajaClient({ mes, hoy, soloSin, sinClasificar, rubros, egresos }: {
  mes: string; hoy: string; soloSin: boolean; sinClasificar: number; rubros: { id: string; ruta: string }[]; egresos: Fila[];
}) {
  const router = useRouter();
  const [edit, setEdit] = useState<Record<string, { clase: string; rubroId: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const totales = egresos.reduce((m, e) => m.set(e.clase ?? "sin", (m.get(e.clase ?? "sin") ?? 0) + e.monto), new Map<string, number>());
  const rutaDe = new Map(rubros.map((r) => [r.id, r.ruta]));

  async function guardar(f: Fila) {
    const e = edit[f.id];
    setBusy(f.id); setMsg(null);
    const r = await clasificarEgresoCaja(f.id, e.clase, e.clase === "gasto" ? e.rubroId || null : null);
    setBusy(null);
    if (r.ok) { setEdit((x) => { const y = { ...x }; delete y[f.id]; return y; }); setMsg({ ok: true, t: "Egreso clasificado." }); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "No se pudo." });
  }

  return (
    <main className="mx-auto max-w-7xl p-4 sm:p-6">
      <h1 className="text-3xl font-black text-ranch-marron">Egresos de caja</h1>
      <p className="mb-3 text-sm text-ranch-marron/60">
        Cada salida de plata de la caja dice qué es. La mayoría son <b>recaudos</b> (efectivo que se lleva a la oficina) y no son gasto.
        Solo los de clase <b>gasto</b> entran a los egresos y al estado de resultados, con su rubro; las devoluciones restan ventas.
      </p>
      <form method="get" className="mb-3 flex flex-wrap items-end gap-2">
        <label className="text-xs text-ranch-marron/70">Mes<br /><input type="month" name="mes" defaultValue={mes} max={hoy.slice(0, 7)} className="rounded-lg border border-ranch-marron/30 px-3 py-2 text-sm" /></label>
        <button className="rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema">Ver mes</button>
        <a href="?ver=sin" className={`rounded-lg border px-3 py-2 text-sm font-semibold ${soloSin ? "border-amber-500 bg-amber-50 text-amber-900" : "border-ranch-marron/30 text-ranch-marron"}`}>
          Sin clasificar ({sinClasificar})
        </a>
      </form>
      <p className="mb-3 text-xs text-ranch-marron/60">
        {soloSin ? "Todos los egresos sin clasificar." : `En el mes: `}
        {[...totales].map(([c, v]) => `${c === "sin" ? "Sin clasificar" : ETIQUETA_CLASE[c as ClaseEgreso]} ${formatearCOP(v)}`).join(" · ")}
      </p>
      {msg && <p className={`mb-3 rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      <div className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white">
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="border-b border-ranch-marron/15 text-left text-[11px] text-ranch-marron/50">
            {["Día", "Hora", "Caja", "Recibo", "Concepto", "Entregado a", "Entregado por"].map((t) => <th key={t} className="whitespace-nowrap px-2 py-1">{t}</th>)}
            <th className="whitespace-nowrap px-2 py-1 text-right">Valor</th><th className="whitespace-nowrap px-2 py-1">Qué es</th>
          </tr></thead>
          <tbody>
            {!egresos.length && <tr><td colSpan={9} className="px-3 py-6 text-center text-ranch-marron/50 normal-case">{soloSin ? "No hay egresos sin clasificar. 👍" : "No hay egresos de caja en el mes."}</td></tr>}
            {egresos.map((f) => {
              const e = edit[f.id];
              return (
                <tr key={f.id} className="border-b border-ranch-marron/10 align-top">
                  <td className="whitespace-nowrap px-2 py-0.5 tabular-nums">{diaDe(f.fecha)}</td>
                  <td className="whitespace-nowrap px-2 py-0.5 tabular-nums text-ranch-marron/70">{horaDe(f.fecha)}</td>
                  <td className="whitespace-nowrap px-2 py-0.5 text-ranch-marron/70">{f.caja}</td>
                  <td className="whitespace-nowrap px-2 py-0.5 tabular-nums text-ranch-marron/70">{f.numero ?? "—"}</td>
                  <td className="px-2 py-0.5">{f.concepto}</td>
                  <td className="px-2 py-0.5 text-ranch-marron/70">{f.tercero ?? "—"}</td>
                  <td className="px-2 py-0.5 text-ranch-marron/70">{f.cajero}</td>
                  <td className="whitespace-nowrap px-2 py-0.5 text-right font-bold tabular-nums">{formatearCOP(f.monto)}</td>
                  <td className="px-2 py-0.5">
                    {e ? (
                      <div className="flex flex-col gap-1">
                        <select value={e.clase} onChange={(x) => setEdit({ ...edit, [f.id]: { ...e, clase: x.target.value } })} className="rounded border px-2 py-1 text-sm" aria-label="Qué es">
                          {CLASES_EGRESO.map((c) => <option key={c} value={c}>{ETIQUETA_CLASE[c]}</option>)}
                        </select>
                        {e.clase === "gasto" && (
                          <select value={e.rubroId} onChange={(x) => setEdit({ ...edit, [f.id]: { ...e, rubroId: x.target.value } })} className="max-w-xs rounded border px-2 py-1 text-sm" aria-label="Rubro">
                            <option value="">Rubro…</option>{rubros.map((r) => <option key={r.id} value={r.id}>{r.ruta}</option>)}
                          </select>
                        )}
                        <div className="flex gap-1">
                          <button disabled={busy === f.id} onClick={() => guardar(f)} className="rounded bg-ranch-marron px-2 py-1 text-xs font-semibold text-ranch-crema disabled:opacity-50">Guardar</button>
                          <button onClick={() => setEdit((x) => { const y = { ...x }; delete y[f.id]; return y; })} className="rounded border px-2 py-1 text-xs">Cancelar</button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        {f.clase ? (
                          <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${COLOR[f.clase]}`}>{ETIQUETA_CLASE[f.clase as ClaseEgreso]}{f.clase === "gasto" && f.rubroId ? ` · ${rutaDe.get(f.rubroId) ?? ""}` : ""}</span>
                        ) : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Sin clasificar{f.sugerida ? ` · parece ${ETIQUETA_CLASE[f.sugerida].toLowerCase()}` : ""}</span>}
                        {f.automatico && <span className="text-[10px] text-ranch-marron/40">(automático)</span>}
                        <button onClick={() => setEdit({ ...edit, [f.id]: { clase: f.clase ?? f.sugerida ?? "gasto", rubroId: f.rubroId ?? "" } })} className="text-[11px] font-semibold uppercase text-ranch-marron underline">{f.clase ? "Cambiar" : "Clasificar"}</button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}
