"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { registrarValorPaquete } from "../actions";
import { formatearCOP } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";
import type { ValorPaquete } from "@/lib/bonos/bonos";

interface Paquete { id: string; nombre: string; descripcion: string | null; activo: boolean; valor: ValorPaquete | null; historial: ValorPaquete[]; deTaquilla: boolean }

export default function PaquetesClient({ hoy, puedeEditar, paquetes: todos }: { hoy: string; puedeEditar: boolean; paquetes: Paquete[] }) {
  const paquetes = todos.filter((p) => !p.deTaquilla);
  const tarifas = todos.filter((p) => p.deTaquilla);
  const router = useRouter();
  const [abierto, setAbierto] = useState<string | null>(null);
  const [f, setF] = useState({ parque: "", restaurante: "", desde: hoy, motivo: "" });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const campo = "rounded border px-2 py-1 text-sm";

  async function guardar(id: string) {
    setOcupado(true);
    const r = await registrarValorPaquete(id, { valorParque: Number(f.parque), valorRestaurante: Number(f.restaurante), vigenteDesde: f.desde, motivo: f.motivo });
    setOcupado(false);
    if (r.ok) { setMsg({ ok: true, t: "Valor registrado." }); setAbierto(null); setF({ parque: "", restaurante: "", desde: hoy, motivo: "" }); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  return (
    <main className="mx-auto max-w-4xl p-4 sm:p-6">
      <Link href="/admin/bonos" className="text-sm underline">← Bonos empresariales</Link>
      <h1 className="mb-1 text-3xl font-black text-ranch-marron">Paquetes de bonos</h1>
      <p className="mb-4 text-sm text-ranch-marron/60">Cada paquete tiene un valor de parque y uno de restaurante, con vigencia por fechas. Un valor nuevo no cambia las entregas ya hechas: cada entrega guarda el valor del día.{!puedeEditar && " Solo el administrador cambia los valores."}</p>
      {msg && <p className={`mb-3 rounded p-2 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>{msg.t}</p>}
      <div className="space-y-3">
        {paquetes.map((p) => (
          <section key={p.id} className={`rounded-xl border border-ranch-marron/15 bg-white p-3 ${p.activo ? "" : "opacity-60"}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-black text-ranch-marron">{p.nombre}{p.activo ? "" : " (inactivo)"}</h2>
              <span className="text-sm">{p.valor ? <>Parque <b>{formatearCOP(p.valor.valorParque)}</b> · Restaurante <b>{formatearCOP(p.valor.valorRestaurante)}</b> · Total <b>{formatearCOP(p.valor.valorParque + p.valor.valorRestaurante)}</b></> : "Sin valor vigente hoy"}</span>
            </div>
            {p.descripcion && <p className="text-sm text-ranch-marron/60">{p.descripcion}</p>}
            <table className="mt-2 w-full text-xs">
              <thead className="text-left uppercase text-ranch-marron/60"><tr><th>Desde</th><th>Hasta</th><th className="text-right">Parque</th><th className="text-right">Restaurante</th></tr></thead>
              <tbody>
                {p.historial.map((h) => (
                  <tr key={h.vigenteDesde} className="border-t border-ranch-marron/10">
                    <td className="py-1">{fechaAMD(h.vigenteDesde)}</td><td>{h.vigenteHasta ? fechaAMD(h.vigenteHasta) : "vigente"}</td>
                    <td className="text-right">{formatearCOP(h.valorParque)}</td><td className="text-right">{formatearCOP(h.valorRestaurante)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {puedeEditar && (abierto === p.id ? (
              <div className="mt-2 flex flex-wrap items-end gap-2 rounded bg-ranch-marron/5 p-2 text-sm">
                <label>Parque ($)<br /><input className={`${campo} w-28`} inputMode="numeric" value={f.parque} onChange={(e) => setF({ ...f, parque: e.target.value.replace(/\D/g, "") })} /></label>
                <label>Restaurante ($)<br /><input className={`${campo} w-28`} inputMode="numeric" value={f.restaurante} onChange={(e) => setF({ ...f, restaurante: e.target.value.replace(/\D/g, "") })} /></label>
                <label>Vigente desde<br /><input type="date" className={campo} value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} /></label>
                <label className="grow">Motivo<br /><input className={`${campo} w-full`} value={f.motivo} onChange={(e) => setF({ ...f, motivo: e.target.value })} /></label>
                <button disabled={ocupado} onClick={() => guardar(p.id)} className="rounded bg-ranch-marron px-3 py-1 font-bold text-ranch-crema disabled:opacity-50">Guardar</button>
                <button onClick={() => setAbierto(null)} className="underline">Cancelar</button>
              </div>
            ) : (
              <button className="mt-2 text-sm underline" onClick={() => { setAbierto(p.id); setMsg(null); setF({ parque: String(p.valor?.valorParque ?? ""), restaurante: String(p.valor?.valorRestaurante ?? ""), desde: hoy, motivo: "" }); }}>Registrar nuevo valor</button>
            ))}
          </section>
        ))}
        {paquetes.length === 0 && <p className="text-sm text-ranch-marron/60">No hay paquetes. Se cargan con <code>npm run bonos:paquetes</code>.</p>}
      </div>

      <h2 className="mb-1 mt-6 text-lg font-black text-ranch-marron">Tarifas de taquilla</h2>
      <p className="mb-2 text-sm text-ranch-marron/60">También se venden en bonos, al precio de taquilla del día de la entrega y sin parte de restaurante. Si cambia la tarifa, cambia aquí sola.</p>
      <div className="overflow-x-auto rounded-xl border border-ranch-marron/15 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-ranch-marron/5 text-left text-xs uppercase text-ranch-marron/70"><tr><th className="p-2">Tarifa</th><th className="p-2 text-right">Parque</th></tr></thead>
          <tbody>
            {tarifas.map((p) => (
              <tr key={p.id} className="border-t border-ranch-marron/10"><td className="p-2">{p.nombre}</td><td className="p-2 text-right font-bold">{p.valor ? formatearCOP(p.valor.valorParque) : "Sin tarifa vigente"}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
