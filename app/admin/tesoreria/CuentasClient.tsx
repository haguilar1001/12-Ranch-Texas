"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { guardarCuenta, activarCuenta, asignarCuentaMedio } from "./actions";
import { TIPOS_CUENTA, type TipoCuenta } from "@/lib/tesoreria/tesoreria";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";

interface Cuenta {
  id: string; nombre: string; tipo: TipoCuenta; entidad: string | null; numero: string | null; saldoInicial: number;
  fechaInicial: string; fondoFijo: number | null; observaciones: string | null; orden: number; activo: boolean;
}
interface Medio { id: string; nombre: string; efectivo: boolean; sinRecaudo: boolean; cuentaId: string | null }

const vacia = (hoy: string) => ({ nombre: "", tipo: "banco" as TipoCuenta, entidad: "", numero: "", saldo: "", negativo: false, fecha: hoy, fondo: "", obs: "", orden: "0" });

// Configuración de Tesorería (administrador): cuentas y a qué cuenta llega cada medio de pago.
export default function CuentasClient({ hoy, cuentas, medios }: { hoy: string; cuentas: Cuenta[]; medios: Medio[] }) {
  const router = useRouter();
  const [editando, setEditando] = useState<string | null>(null); // id, "nueva" o null
  const [f, setF] = useState(vacia(hoy));
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const set = (k: keyof ReturnType<typeof vacia>, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));
  const activas = cuentas.filter((c) => c.activo);

  function abrir(c?: Cuenta) {
    setMsg(null);
    if (!c) { setF(vacia(hoy)); setEditando("nueva"); return; }
    setF({
      nombre: c.nombre, tipo: c.tipo, entidad: c.entidad ?? "", numero: c.numero ?? "", saldo: String(Math.abs(c.saldoInicial)),
      negativo: c.saldoInicial < 0, fecha: c.fechaInicial, fondo: c.fondoFijo ? String(c.fondoFijo) : "", obs: c.observaciones ?? "", orden: String(c.orden),
    });
    setEditando(c.id);
  }

  async function guardar() {
    setOcupado(true);
    const saldo = parseCOP(f.saldo) * (f.negativo ? -1 : 1);
    const r = await guardarCuenta(editando === "nueva" ? null : editando, {
      nombre: f.nombre, tipo: f.tipo, entidad: f.entidad, numero: f.numero, saldoInicial: saldo, fechaInicial: f.fecha,
      fondoFijo: f.fondo ? parseCOP(f.fondo) : null, observaciones: f.obs, orden: Number(f.orden) || 0,
    });
    setOcupado(false);
    if (r.ok) { setEditando(null); setMsg({ ok: true, t: "Cuenta guardada." }); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  async function ejecutar(p: Promise<{ ok: boolean; error?: string }>) {
    const r = await p;
    if (r.ok) router.refresh();
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  const campo = "w-full rounded border px-2 py-1";
  return (
    <section className="space-y-5">
      <div className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-bold text-ranch-marron">Cuentas</h2>
          <button onClick={() => abrir()} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema">+ Nueva cuenta</button>
        </div>

        {editando && (
          <div className="mb-4 rounded-xl bg-ranch-crema/50 p-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="text-sm"><span className="block text-ranch-marron/70">Nombre</span>
                <input value={f.nombre} onChange={(e) => set("nombre", e.target.value)} placeholder="BANCOLOMBIA CORRIENTE" className={campo} /></label>
              <label className="text-sm"><span className="block text-ranch-marron/70">Tipo</span>
                <select value={f.tipo} onChange={(e) => set("tipo", e.target.value)} className={campo}>
                  {TIPOS_CUENTA.map((t) => <option key={t.id} value={t.id}>{t.icono} {t.label}</option>)}
                </select></label>
              {(f.tipo === "banco" || f.tipo === "billetera") && (
                <label className="text-sm"><span className="block text-ranch-marron/70">Banco o billetera</span>
                  <input value={f.entidad} onChange={(e) => set("entidad", e.target.value)} placeholder={f.tipo === "banco" ? "BANCOLOMBIA" : "NEQUI"} className={campo} /></label>
              )}
              {(f.tipo === "banco" || f.tipo === "billetera") && (
                <label className="text-sm"><span className="block text-ranch-marron/70">Número o últimos dígitos</span>
                  <input value={f.numero} onChange={(e) => set("numero", e.target.value)} placeholder="…1234" className={campo} /></label>
              )}
              {f.tipo === "caja_menor" && (
                <label className="text-sm"><span className="block text-ranch-marron/70">Fondo fijo</span>
                  <input value={f.fondo ? formatearMiles(parseCOP(f.fondo)) : ""} onChange={(e) => set("fondo", e.target.value)} inputMode="numeric" className={`${campo} text-right`} /></label>
              )}
              <label className="text-sm"><span className="block text-ranch-marron/70">Saldo inicial</span>
                <span className="flex gap-1">
                  <input value={f.saldo ? formatearMiles(parseCOP(f.saldo)) : ""} onChange={(e) => set("saldo", e.target.value)} inputMode="numeric" placeholder="0" className={`${campo} text-right`} />
                  <label className="flex items-center gap-1 whitespace-nowrap text-xs"><input type="checkbox" checked={f.negativo} onChange={(e) => set("negativo", e.target.checked)} />sobregiro</label>
                </span></label>
              <label className="text-sm"><span className="block text-ranch-marron/70">Saldo a la fecha</span>
                <input type="date" value={f.fecha} max={hoy} onChange={(e) => set("fecha", e.target.value)} className={campo} /></label>
              <label className="text-sm"><span className="block text-ranch-marron/70">Orden</span>
                <input type="number" value={f.orden} onChange={(e) => set("orden", e.target.value)} className={campo} /></label>
              <label className="text-sm sm:col-span-3"><span className="block text-ranch-marron/70">Observaciones</span>
                <input value={f.obs} onChange={(e) => set("obs", e.target.value)} className={campo} /></label>
            </div>
            <p className="mt-2 text-xs text-ranch-marron/60">El saldo inicial es lo que había en la cuenta al comenzar ese día (según el extracto o el conteo). Desde esa fecha la app suma y resta los movimientos.</p>
            <div className="mt-3 flex justify-end gap-2">
              <button onClick={() => setEditando(null)} className="rounded-lg border px-4 py-1.5 text-sm">Cancelar</button>
              <button onClick={guardar} disabled={ocupado} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema disabled:opacity-50">{ocupado ? "Guardando…" : "Guardar"}</button>
            </div>
          </div>
        )}
        {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Cuenta</th><th>Tipo</th><th className="text-right">Saldo inicial</th><th>Desde</th><th></th></tr></thead>
          <tbody>
            {cuentas.map((c) => (
              <tr key={c.id} className={`border-t border-ranch-marron/10 ${c.activo ? "" : "text-ranch-marron/40"}`}>
                <td className="py-0.5">{c.nombre}{c.entidad ? <span className="text-xs text-ranch-marron/50"> · {c.entidad}{c.numero ? ` ${c.numero}` : ""}</span> : null}</td>
                <td>{TIPOS_CUENTA.find((t) => t.id === c.tipo)?.label}</td>
                <td className="text-right">{formatearCOP(c.saldoInicial)}</td>
                <td>{fechaAMD(c.fechaInicial)}</td>
                <td className="whitespace-nowrap text-right">
                  <button onClick={() => abrir(c)} className="mr-1 rounded border px-2 py-0.5 text-xs">Editar</button>
                  <button onClick={() => ejecutar(activarCuenta(c.id, !c.activo))} className="rounded border px-2 py-0.5 text-xs">{c.activo ? "Inactivar" : "Activar"}</button>
                </td>
              </tr>
            ))}
            {!cuentas.length && <tr><td colSpan={5} className="py-2 text-ranch-marron/40 normal-case">Sin cuentas.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
        <h2 className="font-bold text-ranch-marron">¿A qué cuenta llega cada medio de pago de la taquilla?</h2>
        <p className="mb-3 text-xs text-ranch-marron/60">Con esto, las ventas con tarjeta, transferencia, Nequi… aparecen por día en &quot;Recibir de la taquilla&quot;. El efectivo llega por los recaudos y se recibe en la caja general.</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {medios.map((m) => (
            <label key={m.id} className="flex items-center justify-between gap-2 rounded-lg border border-ranch-marron/10 px-3 py-2 text-sm">
              <span>{m.nombre}{m.sinRecaudo && <span className="ml-2 text-xs text-ranch-marron/50">Ya pagado antes (no entra plata ese día)</span>}</span>
              {m.efectivo ? <span className="text-xs text-ranch-marron/50">Por recaudos</span> : (
                <select value={m.cuentaId ?? ""} onChange={(e) => ejecutar(asignarCuentaMedio(m.id, e.target.value || null))} className="rounded border px-2 py-1 text-sm">
                  <option value="">— No se recibe —</option>
                  {activas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              )}
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}
