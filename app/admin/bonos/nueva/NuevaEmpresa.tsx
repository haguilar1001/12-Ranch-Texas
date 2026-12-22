"use client";

import { useState } from "react";
import { crearEmpresa, type EmpresaBono } from "../actions";
import type { EntradaCliente } from "../../cxc/actions";

const TIPOS: [EntradaCliente["tipo"], string][] = [["empresa", "Empresa"], ["caja_compensacion", "Caja de compensación"], ["colegio", "Colegio"], ["otro", "Otro"]];

/** Crear la empresa sin salir de la entrega: al guardar queda escogida y no se pierde lo digitado. */
export default function NuevaEmpresa({ onCreada, onCancelar }: { onCreada: (e: EmpresaBono) => void; onCancelar: () => void }) {
  const [f, setF] = useState({ nombre: "", nit: "", tipo: "empresa" as EntradaCliente["tipo"], contacto: "", telefono: "", email: "" });
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const campo = "w-full rounded border bg-white px-2 py-1 text-sm";

  async function guardar() {
    setError(null);
    setOcupado(true);
    try {
      const r = await crearEmpresa(f);
      if (r.ok && r.empresa) onCreada(r.empresa);
      else setError(r.error ?? "No se pudo crear la empresa.");
    } catch {
      setError("No hubo respuesta del servidor. Revisa la conexión e intenta de nuevo.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div role="group" aria-label="Nueva empresa" className="grid grid-cols-1 gap-3 rounded-lg border border-ranch-dorado/50 bg-ranch-dorado/10 p-3 sm:col-span-2 sm:grid-cols-2">
      <p className="font-bold text-ranch-marron sm:col-span-2">Nueva empresa</p>
      <label className="text-sm">Nombre o razón social *
        <input autoFocus className={campo} value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
      </label>
      <label className="text-sm">NIT
        <input className={campo} value={f.nit} onChange={(e) => setF({ ...f, nit: e.target.value })} />
      </label>
      <label className="text-sm">Tipo
        <select className={campo} value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as EntradaCliente["tipo"] })}>
          {TIPOS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <label className="text-sm">Contacto
        <input className={campo} value={f.contacto} onChange={(e) => setF({ ...f, contacto: e.target.value })} />
      </label>
      <label className="text-sm">Teléfono
        <input className={campo} inputMode="tel" value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} />
      </label>
      <label className="text-sm">Correo
        <input className={campo} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
      </label>
      {error && <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800 sm:col-span-2">{error}</p>}
      <div className="flex gap-3 sm:col-span-2">
        <button type="button" disabled={ocupado || f.nombre.trim().length < 3} onClick={guardar} className="rounded bg-ranch-marron px-3 py-1.5 text-sm font-bold text-ranch-crema disabled:opacity-50">{ocupado ? "Creando…" : "Crear empresa"}</button>
        <button type="button" disabled={ocupado} onClick={onCancelar} className="px-2 py-1.5 text-sm underline">Cancelar</button>
      </div>
    </div>
  );
}
