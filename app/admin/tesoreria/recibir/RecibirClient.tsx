"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { recibirRecaudos, recibirVentaElectronica } from "../actions";
import type { RecaudoPendiente, VentaPendiente } from "@/lib/tesoreria/tesoreria-bd";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";

export default function RecibirClient({ hoy, cajas, recaudos, ventas }: { hoy: string; cajas: { id: string; nombre: string }[]; recaudos: RecaudoPendiente[]; ventas: VentaPendiente[] }) {
  const router = useRouter();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [caja, setCaja] = useState(cajas[0]?.id ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // Por fila de venta: valor que llegó y fecha en que llegó (por defecto, lo vendido y el mismo día).
  const [llego, setLlego] = useState<Record<string, { valor: string; fecha: string }>>({});
  const clave = (v: VentaPendiente) => `${v.medioId}|${v.dia}`;
  const totalSel = recaudos.filter((r) => sel.has(r.id)).reduce((t, r) => t + r.monto, 0);

  function alternar(id: string) {
    setSel((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  async function recibir() {
    setOcupado(true);
    const r = await recibirRecaudos([...sel], caja);
    setOcupado(false);
    if (r.ok) { setSel(new Set()); setMsg({ ok: true, t: `${r.n} recaudo(s) recibidos por ${formatearCOP(totalSel)}.` }); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  async function recibirVenta(v: VentaPendiente) {
    const l = llego[clave(v)];
    setOcupado(true);
    const r = await recibirVentaElectronica(v.medioId, v.dia, l?.valor ? parseCOP(l.valor) : v.vendido, l?.fecha || v.dia);
    setOcupado(false);
    if (r.ok) { setMsg({ ok: true, t: `${v.medio} del ${v.dia} recibido en ${v.cuenta}.` }); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  return (
    <div className="space-y-5">
      {msg && <p className={`rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      <section className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-ranch-marron">💵 Recaudos en efectivo ({recaudos.length})</h2>
          {cajas.length > 0 && recaudos.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <button onClick={() => setSel(sel.size === recaudos.length ? new Set() : new Set(recaudos.map((r) => r.id)))} className="rounded border px-2 py-1">{sel.size === recaudos.length ? "Quitar todos" : "Marcar todos"}</button>
              {cajas.length > 1 && (
                <select value={caja} onChange={(e) => setCaja(e.target.value)} className="rounded border px-2 py-1">{cajas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
              )}
              <button onClick={recibir} disabled={!sel.size || ocupado} className="rounded-lg bg-ranch-marron px-4 py-1.5 font-semibold text-ranch-crema disabled:opacity-40">
                Recibir {sel.size ? `${sel.size} · ${formatearCOP(totalSel)}` : ""}
              </button>
            </div>
          )}
        </div>
        {!cajas.length ? (
          <p className="text-sm text-ranch-marron/50">Crea una cuenta de tipo Caja general para recibir los recaudos.</p>
        ) : (
          <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
            <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="w-8"></th><th className="py-1">Fecha</th><th>Taquilla</th><th>Entregado a</th><th>Concepto</th><th className="text-right">Valor</th></tr></thead>
            <tbody>
              {recaudos.map((r) => (
                <tr key={r.id} onClick={() => alternar(r.id)} className={`cursor-pointer border-t border-ranch-marron/10 ${sel.has(r.id) ? "bg-ranch-dorado/15" : "hover:bg-ranch-crema/40"}`}>
                  <td><input type="checkbox" readOnly checked={sel.has(r.id)} /></td>
                  <td className="whitespace-nowrap py-0.5">{fechaAMD(r.fecha)}</td>
                  <td>{r.caja}{r.numero ? <span className="text-xs text-ranch-marron/50"> · N.° {r.numero}</span> : null}</td>
                  <td>{r.tercero ?? "—"}</td>
                  <td className="text-xs text-ranch-marron/70">{r.concepto}</td>
                  <td className="whitespace-nowrap text-right font-semibold">{formatearCOP(r.monto)}</td>
                </tr>
              ))}
              {!recaudos.length && <tr><td colSpan={6} className="py-2 text-ranch-marron/40 normal-case">Nada pendiente.</td></tr>}
            </tbody>
          </table>
        )}
      </section>

      <section className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
        <h2 className="font-bold text-ranch-marron">💳 Ventas electrónicas por día ({ventas.length})</h2>
        <p className="mb-3 text-xs text-ranch-marron/60">Si llegó menos de lo vendido (comisión del banco o del datáfono), escribe lo que llegó: la diferencia queda como comisión.</p>
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Día de venta</th><th>Medio</th><th>Cuenta</th><th className="text-right">Vendido</th><th className="text-right">Llegó</th><th>Fecha llegada</th><th></th></tr></thead>
          <tbody>
            {ventas.map((v) => {
              const l = llego[clave(v)];
              const cambiar = (k: "valor" | "fecha", x: string) => setLlego((p) => ({ ...p, [clave(v)]: { valor: p[clave(v)]?.valor ?? "", fecha: p[clave(v)]?.fecha ?? "", [k]: x } }));
              return (
                <tr key={clave(v)} className="border-t border-ranch-marron/10">
                  <td className="whitespace-nowrap py-0.5">{fechaAMD(v.dia)}</td>
                  <td>{v.medio} <span className="text-xs text-ranch-marron/50">· {v.n} pago(s)</span></td>
                  <td className="text-xs">{v.cuenta}</td>
                  <td className="whitespace-nowrap text-right font-semibold">{formatearCOP(v.vendido)}</td>
                  <td className="text-right"><input value={l?.valor ? formatearMiles(parseCOP(l.valor)) : ""} onChange={(e) => cambiar("valor", e.target.value)} placeholder={formatearMiles(v.vendido)} inputMode="numeric" className="w-28 rounded border px-1 py-0.5 text-right" /></td>
                  <td><input type="date" value={l?.fecha || v.dia} min={v.dia} max={hoy} onChange={(e) => cambiar("fecha", e.target.value)} className="rounded border px-1 py-0.5" /></td>
                  <td className="text-right"><button onClick={() => recibirVenta(v)} disabled={ocupado} className="rounded-lg bg-ranch-marron px-3 py-1 text-xs font-semibold text-ranch-crema disabled:opacity-40">Recibir</button></td>
                </tr>
              );
            })}
            {!ventas.length && <tr><td colSpan={7} className="py-2 text-ranch-marron/40 normal-case">Nada pendiente (o los medios de pago aún no tienen cuenta asignada).</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
