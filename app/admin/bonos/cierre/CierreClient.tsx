"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cerrarVencidosAhora } from "../actions";
import { formatearCOP, formatearMiles } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";
import type { PrevisualCierre } from "@/lib/bonos/reportes";

export default function CierreClient({ prev, puedeCerrar }: { prev: PrevisualCierre; puedeCerrar: boolean }) {
  const router = useRouter();
  const [confirmando, setConfirmando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function cerrar() {
    setOcupado(true);
    try {
      const r = await cerrarVencidosAhora();
      setMsg(r.ok ? { ok: true, t: r.aviso ?? "Cierre hecho." } : { ok: false, t: r.error ?? "Error" });
      // Aunque haya fallas parciales, lo que sí se cerró debe verse.
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, t: `No se pudo hacer el cierre: ${e instanceof Error ? e.message : "error de conexión"}. Recarga para ver qué quedó cerrado.` });
    } finally {
      setOcupado(false);
      setConfirmando(false);
    }
  }

  return (
    <section className="rounded-xl border border-ranch-marron/15 bg-white p-4">
      <h2 className="mb-2 text-lg font-black text-ranch-marron">Lo que se cerraría hoy</h2>
      {prev.lineas === 0 ? <p className="text-sm text-ranch-marron/60">No hay bonos vencidos pendientes de cierre.</p> : (
        <>
          <p className="mb-2 text-sm"><b>{formatearMiles(prev.cantidad)}</b> bono(s) en {formatearMiles(prev.lineas)} línea(s) de {formatearMiles(prev.entregas)} entrega(s): ingreso del parque <b>{formatearCOP(prev.valorParque)}</b> <span className="text-ranch-marron/60">(restaurante {formatearCOP(prev.valorRestaurante)}: no es ingreso del parque, se cobra aparte)</span>.</p>
          <div className="max-h-72 overflow-auto rounded border border-ranch-marron/10">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-ranch-marron/5 text-left uppercase text-ranch-marron/70"><tr><th className="p-1">Empresa</th><th className="p-1">Lote</th><th className="p-1">Paquete</th><th className="p-1">Venció</th><th className="p-1 text-right">Bonos</th><th className="p-1 text-right">Ingreso parque</th><th className="p-1 text-right font-normal normal-case">Restaurante (no es ingreso)</th></tr></thead>
              <tbody>
                {prev.detalle.map((d, i) => (
                  <tr key={i} className="border-t border-ranch-marron/10"><td className="p-1">{d.cliente}</td><td className="p-1">{d.lote}/{d.anio}</td><td className="p-1">{d.paquete}</td><td className="p-1">{fechaAMD(d.vence)}</td>
                    <td className="p-1 text-right">{formatearMiles(d.cantidad)}</td><td className="p-1 text-right">{formatearCOP(d.valorParque)}</td><td className="p-1 text-right text-ranch-marron/50">{formatearCOP(d.valorRestaurante)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {puedeCerrar ? (
            confirmando ? (
              <div className="mt-3 rounded bg-amber-50 p-3 text-sm">
                <p className="mb-2">Vas a cerrar {formatearMiles(prev.entregas)} entrega(s) y registrar {formatearCOP(prev.valorParque)} como ingreso del parque por bonos vencidos. Después no se podrán anular ni prorrogar. ¿Continuar?</p>
                <button disabled={ocupado} onClick={cerrar} className="mr-3 rounded bg-red-700 px-3 py-1 font-bold text-white disabled:opacity-50">{ocupado ? "Cerrando…" : "Sí, cerrar vencidos"}</button>
                <button onClick={() => setConfirmando(false)} className="underline">Cancelar</button>
              </div>
            ) : <button onClick={() => { setConfirmando(true); setMsg(null); }} className="mt-3 rounded bg-ranch-marron px-4 py-2 font-bold text-ranch-crema">Cerrar vencidos…</button>
          ) : <p className="mt-3 text-sm text-ranch-marron/60">Solo el administrador puede hacer el cierre.</p>}
        </>
      )}
      {msg && <p className={`mt-3 rounded p-2 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>{msg.t}</p>}
    </section>
  );
}
