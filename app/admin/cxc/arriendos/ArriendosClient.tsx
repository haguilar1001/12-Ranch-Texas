"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { guardarContrato, generarCuotas } from "../actions";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";

interface Contrato { id: string; clienteId: string; cliente: string; descripcion: string; cuota: number; diaCobro: number; desde: string; hasta: string | null; activo: boolean; pendientes: number; debe: number }

export default function ArriendosClient({ hoy, clientes, contratos, manuales }: {
  hoy: string; clientes: { id: string; nombre: string }[]; contratos: Contrato[]; manuales: { fecha: string; valor: number; descripcion: string }[];
}) {
  const router = useRouter();
  const vacio = { clienteId: "", descripcion: "", cuota: "", diaCobro: "1", desde: hoy.slice(0, 8) + "01", hasta: "", activo: true };
  const [editando, setEditando] = useState<string | null>(null);
  const [f, setF] = useState(vacio);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const pendientes = contratos.reduce((t, c) => t + c.pendientes, 0);

  async function correr(p: Promise<{ ok: boolean; error?: string; n?: number }>, ok: (n?: number) => string) {
    setOcupado(true);
    const r = await p;
    setOcupado(false);
    if (r.ok) { setMsg({ ok: true, t: ok(r.n) }); setEditando(null); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }
  function abrir(c?: Contrato) {
    setMsg(null);
    setF(c ? { clienteId: c.clienteId, descripcion: c.descripcion, cuota: String(c.cuota), diaCobro: String(c.diaCobro), desde: c.desde, hasta: c.hasta ?? "", activo: c.activo } : vacio);
    setEditando(c?.id ?? "nuevo");
  }
  const campo = "w-full rounded border px-2 py-1 text-sm";

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Arriendos</h1>
        <Link href="/admin/cxc" className="text-sm text-ranch-marron underline">← Cuentas por cobrar</Link>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">Cada contrato tiene su cuota mensual. Cada mes la app crea la cuenta de cobro y la venta de la línea ARRIENDOS: ya no hay que cargarlos a mano en Ventas fuera de taquilla.</p>
      {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button onClick={() => abrir()} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema">+ Nuevo contrato</button>
        <button disabled={ocupado || !pendientes} onClick={() => correr(generarCuotas(), (n) => `Se generaron ${n} cuota(s).`)} className="rounded-lg bg-ranch-verde px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
          Generar cuotas pendientes ({pendientes})
        </button>
        {!clientes.length && <span className="text-xs text-amber-800">Primero crea el arrendatario en Cuentas por cobrar → + Cliente.</span>}
      </div>

      {editando && (
        <section className="mb-4 grid grid-cols-2 gap-2 rounded-2xl border-2 border-ranch-dorado bg-white p-4 sm:grid-cols-4">
          <label className="col-span-2 text-xs">Arrendatario<select value={f.clienteId} onChange={(e) => setF({ ...f, clienteId: e.target.value })} className={campo}><option value="">Selecciona…</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
          <label className="col-span-2 text-xs">Qué se arrienda<input value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} placeholder="LOCAL DE COMIDAS 2" className={campo} /></label>
          <label className="text-xs">Cuota mensual<input value={f.cuota ? formatearMiles(parseCOP(f.cuota)) : ""} onChange={(e) => setF({ ...f, cuota: e.target.value })} inputMode="numeric" className={`${campo} text-right`} /></label>
          <label className="text-xs">Día de cobro (1-28)<input value={f.diaCobro} onChange={(e) => setF({ ...f, diaCobro: e.target.value })} inputMode="numeric" className={campo} /></label>
          <label className="text-xs">Desde<input type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} className={campo} /></label>
          <label className="text-xs">Hasta (opcional)<input type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} className={campo} /></label>
          <label className="col-span-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={f.activo} onChange={(e) => setF({ ...f, activo: e.target.checked })} />Activo</label>
          <div className="col-span-2 flex justify-end gap-2">
            <button onClick={() => setEditando(null)} className="rounded-lg border px-3 py-1 text-sm">Cancelar</button>
            <button disabled={ocupado} onClick={() => correr(guardarContrato(editando === "nuevo" ? null : editando, { clienteId: f.clienteId, descripcion: f.descripcion, cuota: parseCOP(f.cuota), diaCobro: Number(f.diaCobro), desde: f.desde, hasta: f.hasta || null, activo: f.activo }), () => "Contrato guardado.")} className="rounded-lg bg-ranch-marron px-4 py-1 text-sm font-semibold text-ranch-crema">Guardar</button>
          </div>
          <p className="col-span-2 text-xs text-ranch-marron/60 sm:col-span-4">Si el contrato empezó antes de hoy, al generar se crean también las cuotas de los meses ya corridos. Si esos meses ya los cargaste a mano en Ventas fuera de taquilla, pon como fecha de inicio el primer mes que falta, para no duplicar.</p>
        </section>
      )}

      <section className="mb-4 rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Contrato</th><th className="text-right">Cuota</th><th>Cobro</th><th className="text-right">Debe</th><th></th></tr></thead>
          <tbody>
            {contratos.map((c) => (
              <tr key={c.id} className={`border-t border-ranch-marron/10 ${c.activo ? "" : "text-ranch-marron/40"}`}>
                <td className="py-0.5"><b>{c.cliente}</b><span className="ml-2 text-xs">{c.descripcion} · desde {fechaAMD(c.desde)}{c.hasta ? ` hasta ${fechaAMD(c.hasta)}` : ""}</span></td>
                <td className="text-right">{formatearCOP(c.cuota)}</td>
                <td className="text-xs">día {c.diaCobro}{c.pendientes > 0 && <span className="ml-2 text-amber-800">{c.pendientes} por generar</span>}</td>
                <td className="text-right font-semibold">{formatearCOP(c.debe)}</td>
                <td className="text-right"><button onClick={() => abrir(c)} className="rounded border px-2 py-0.5 text-xs">Editar</button></td>
              </tr>
            ))}
            {!contratos.length && <tr><td colSpan={5} className="py-3 text-ranch-marron/40 normal-case">Sin contratos todavía.</td></tr>}
          </tbody>
        </table>
      </section>

      {manuales.length > 0 && (
        <section className="rounded-2xl border-2 border-ranch-marron/10 bg-ranch-crema/40 p-3 text-sm">
          <h2 className="mb-1 font-bold text-ranch-marron">Arriendos cargados a mano (antes de los contratos)</h2>
          <ul className="text-xs">{manuales.map((m, i) => <li key={i}>{m.fecha} · {formatearCOP(m.valor)} · {m.descripcion}</li>)}</ul>
        </section>
      )}
    </main>
  );
}
