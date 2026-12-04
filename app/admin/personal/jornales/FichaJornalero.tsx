"use client";

import { useState } from "react";
import { guardarJornalero } from "./actions";
import { BANCOS } from "@/lib/extras/extras";
import { TIPOS_CUENTA } from "@/lib/jornales/jornales";

// Ficha del jornalero: nombre, cédula (obligatoria) y cómo se le paga: en efectivo, o por banco
// con banco y cuenta para el archivo de pago.

export interface DatosJornalero { id: string | null; nombre: string; documento: string; efectivo: boolean; bancoCodigo: number | null; numeroCuenta: string; tipoTransaccion: number | null; telefono: string; activo: boolean }

export default function FichaJornalero({ inicial, onGuardado, onCancelar }: {
  inicial: DatosJornalero; onGuardado: (id: string, nombre: string, aviso?: string) => void; onCancelar: () => void;
}) {
  const [f, setF] = useState(inicial);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const campo = "mt-1 w-full rounded-lg border border-ranch-marron/30 px-3 py-2";
  const nequi = f.bancoCodigo === 1507 || f.bancoCodigo === 1551;

  async function guardar() {
    setOcupado(true);
    setError(null);
    const r = await guardarJornalero(f.id, { nombre: f.nombre, documento: f.documento, efectivo: f.efectivo, bancoCodigo: f.bancoCodigo, numeroCuenta: f.numeroCuenta, tipoTransaccion: f.tipoTransaccion, telefono: f.telefono, activo: f.activo });
    setOcupado(false);
    if (!r.ok || !r.id) { setError(r.error ?? "No se pudo guardar."); return; }
    onGuardado(r.id, f.nombre.trim().toUpperCase(), r.aviso);
  }

  return (
    <div className="rounded-xl border-2 border-ranch-dorado/50 bg-ranch-crema/40 p-3">
      <p className="mb-2 text-sm font-bold text-ranch-marron">{f.id ? `Datos de ${inicial.nombre}` : "Jornalero nuevo"} <span className="font-normal text-ranch-marron/60">· {f.efectivo ? "se le paga en efectivo" : "se le paga por banco"}</span></p>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <label className="text-xs text-ranch-marron/60 sm:col-span-2">Nombre completo *
          <input className={campo} value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
        </label>
        <label className="text-xs text-ranch-marron/60">Cédula *
          <input className={campo} inputMode="numeric" value={f.documento} onChange={(e) => setF({ ...f, documento: e.target.value })} />
        </label>
        <div className="text-xs text-ranch-marron/60">Cómo se le paga *
          <div className="mt-1 flex overflow-hidden rounded-lg border border-ranch-marron/30">
            {([[true, "💵 Efectivo"], [false, "🏦 Banco"]] as const).map(([v, t]) => (
              <button key={t} type="button" onClick={() => setF({ ...f, efectivo: v })} className={`flex-1 whitespace-nowrap px-2 py-2 text-sm ${f.efectivo === v ? "bg-ranch-marron font-semibold text-ranch-crema" : "bg-white text-ranch-marron"}`}>{t}</button>
            ))}
          </div>
        </div>
        {!f.efectivo && <>
        <label className="text-xs text-ranch-marron/60">Banco *
          <select className={campo} value={f.bancoCodigo ?? ""} onChange={(e) => setF({ ...f, bancoCodigo: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Escoge…</option>
            {Object.entries(BANCOS).map(([c, n]) => <option key={c} value={c}>{n}</option>)}
          </select>
        </label>
        <label className="text-xs text-ranch-marron/60">{nequi ? "Celular de la cuenta *" : "Número de cuenta *"}
          <input className={campo} inputMode="numeric" value={f.numeroCuenta} onChange={(e) => setF({ ...f, numeroCuenta: e.target.value })} />
        </label>
        <label className="text-xs text-ranch-marron/60">Tipo de cuenta
          <select className={campo} value={f.tipoTransaccion ?? 37} onChange={(e) => setF({ ...f, tipoTransaccion: Number(e.target.value) })}>
            {Object.entries(TIPOS_CUENTA).map(([c, n]) => <option key={c} value={c}>{n}</option>)}
          </select>
        </label>
        </>}
        <label className="text-xs text-ranch-marron/60">Teléfono
          <input className={campo} inputMode="tel" value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} />
        </label>
        {f.id && (
          <label className="flex items-end gap-2 pb-2 text-sm text-ranch-marron">
            <input type="checkbox" checked={f.activo} onChange={(e) => setF({ ...f, activo: e.target.checked })} /> Activo
          </label>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button onClick={guardar} disabled={ocupado} className="rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema disabled:opacity-50">{f.id ? "Guardar" : "Registrar jornalero"}</button>
        <button onClick={onCancelar} className="rounded-lg border border-ranch-marron/20 px-4 py-2 text-sm">Cancelar</button>
      </div>
    </div>
  );
}
