"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { pasarACredito } from "../actions";
import { formatearCOP } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";
import { formatearNumero } from "@/lib/dinero/numero";

interface Venta { pagoId: string; ventaId: string; numero: number; fecha: string; monto: number; cliente: string | null; nit: string | null; asistentes: number; yaEnCartera: boolean }

export default function RevisarClient({ medio, ventas }: { medio: string; ventas: Venta[] }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState<string | null>(null);
  const [f, setF] = useState({ razon: "", nit: "" });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const total = ventas.reduce((t, v) => t + v.monto, 0);

  async function pasar(v: Venta) {
    setOcupado(true);
    const r = await pasarACredito(v.pagoId, f.razon, f.nit);
    setOcupado(false);
    if (r.ok) { setMsg({ ok: true, t: `Venta N.° ${v.numero} pasada a crédito: quedó en cartera de ${f.razon.toUpperCase()}.` }); setAbierto(null); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Ventas por revisar</h1>
        <Link href="/admin/cxc" className="text-sm text-ranch-marron underline">← Cuentas por cobrar</Link>
      </div>
      <p className="mb-3 text-sm text-ranch-marron/60">
        Ventas de 2026 registradas como <b>{medio}</b> en la taquilla ({ventas.length} por {formatearCOP(total)}). Si alguna en realidad quedó debiendo (la empresa paga después),
        pásala a crédito: cambia el medio de pago a CRÉDITO y queda en cartera a nombre de la empresa. Las que sí se pagaron por {medio}, déjalas como están.
      </p>
      <div className="mb-3 flex gap-2 text-sm">
        {["DAVIPLATA", "TRANSFERENCIA"].map((m) => <Link key={m} href={`?medio=${m}`} className={`rounded-full px-3 py-1 ${m === medio ? "bg-ranch-marron text-ranch-crema" : "border border-ranch-marron/25 bg-white"}`}>{m}{m === "TRANSFERENCIA" ? " (≥ $1 M)" : ""}</Link>)}
      </div>
      {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      <section className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Fecha</th><th>Venta</th><th>Comprador</th><th className="text-right">Personas</th><th className="text-right">Valor</th><th></th></tr></thead>
          <tbody>
            {ventas.map((v) => (
              <Fragment key={v.pagoId}>
                <tr className="border-t border-ranch-marron/10">
                  <td className="py-0.5">{fechaAMD(v.fecha)}</td>
                  <td>N.° {v.numero}</td>
                  <td>{v.cliente ?? <span className="text-ranch-marron/40">sin nombre</span>}{v.nit && <span className="ml-2 text-xs text-ranch-marron/50">NIT {v.nit}</span>}</td>
                  <td className="text-right">{formatearNumero(v.asistentes, { max: 3 })}</td>
                  <td className="text-right font-bold">{formatearCOP(v.monto)}</td>
                  <td className="text-right">
                    {v.yaEnCartera ? <span className="text-xs text-ranch-verde">En cartera</span> : (
                      <button onClick={() => { setAbierto(abierto === v.pagoId ? null : v.pagoId); setF({ razon: v.cliente ?? "", nit: v.nit ?? "" }); setMsg(null); }} className="rounded border border-ranch-marron/30 px-2 py-0.5 text-xs">Pasar a crédito</button>
                    )}
                  </td>
                </tr>
                {abierto === v.pagoId && (
                  <tr className="bg-ranch-crema/60">
                    <td colSpan={6} className="p-2">
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="text-xs">Quién debe (razón social)<br /><input autoFocus value={f.razon} onChange={(e) => setF({ ...f, razon: e.target.value })} className="w-64 rounded border px-2 py-1 text-sm" /></label>
                        <label className="text-xs">NIT<br /><input value={f.nit} onChange={(e) => setF({ ...f, nit: e.target.value })} className="w-40 rounded border px-2 py-1 text-sm" /></label>
                        <button disabled={ocupado} onClick={() => pasar(v)} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema disabled:opacity-40">Confirmar: queda por cobrar {formatearCOP(v.monto)}</button>
                        <button onClick={() => setAbierto(null)} className="rounded-lg border px-3 py-1.5 text-sm">Cancelar</button>
                      </div>
                      <p className="mt-1 text-xs text-ranch-marron/60">La venta sigue igual en los reportes de ventas; solo cambia que no entró plata ese día: ahora se debe.</p>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {!ventas.length && <tr><td colSpan={6} className="py-3 text-ranch-marron/40 normal-case">No hay ventas para revisar.</td></tr>}
          </tbody>
        </table>
      </section>
    </main>
  );
}
