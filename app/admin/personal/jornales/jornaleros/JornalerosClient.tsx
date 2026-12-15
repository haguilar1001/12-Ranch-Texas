"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import FichaJornalero, { type DatosJornalero } from "../FichaJornalero";
import { BANCOS } from "@/lib/extras/extras";
import { TIPOS_CUENTA } from "@/lib/jornales/jornales";
import type { Jornalero } from "@/lib/jornales/jornales-bd";
import { formatearCOP } from "@/lib/dinero/cop";

const nuevo: DatosJornalero = { id: null, nombre: "", documento: "", efectivo: true, bancoCodigo: null, numeroCuenta: "", tipoTransaccion: 37, telefono: "", activo: true };

export default function JornalerosClient({ lista }: { lista: Jornalero[] }) {
  const router = useRouter();
  const [ficha, setFicha] = useState<DatosJornalero | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const filas = lista.filter((j) => !busca || j.nombre.includes(busca.toUpperCase()) || (j.documento ?? "").includes(busca.replace(/\D/g, "") || "~"));
  const incompletos = lista.filter((j) => j.activo && j.faltan.length).length;

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Jornaleros</h1>
        <Link href="/admin/personal/jornales" className="text-sm text-ranch-marron underline">← Semana de jornales</Link>
      </div>
      <p className="mb-3 text-sm text-ranch-marron/60">Cédula de cada jornalero y cómo se le paga: en efectivo, o por banco (con su cuenta sale el archivo de Bancolombia). {incompletos > 0 && <b className="text-amber-700">{incompletos} con datos incompletos.</b>}</p>
      {msg && <p className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{msg}</p>}

      <div className="mb-3 flex flex-wrap gap-2">
        <button onClick={() => setFicha({ ...nuevo })} className="rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema">+ Jornalero nuevo</button>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nombre o cédula" className="rounded-lg border border-ranch-marron/30 px-3 py-2 text-sm" />
      </div>
      {ficha && (
        <div className="mb-4">
          <FichaJornalero key={ficha.id ?? "nuevo"} inicial={ficha} onGuardado={(_, nombre, aviso) => { setFicha(null); setMsg(aviso ?? `${nombre} guardado.`); router.refresh(); }} onCancelar={() => setFicha(null)} />
        </div>
      )}

      <section className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <table className="w-full whitespace-nowrap text-xs uppercase leading-tight">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Nombre</th><th>Cédula</th><th>Banco</th><th>Cuenta</th><th>Tipo</th><th>Teléfono</th><th className="text-right">Último día</th><th></th></tr></thead>
          <tbody>
            {filas.map((j) => (
              <tr key={j.id} className={`border-t border-ranch-marron/10 ${!j.activo ? "opacity-50" : ""}`}>
                <td className="py-0.5 pr-2 font-semibold">{j.nombre}{j.vinculo === "extra" && <span className="ml-1 text-[10px] font-normal text-ranch-marron/50">(también extra)</span>}</td>
                <td className="pr-2">{j.documento ?? <span className="text-amber-700">falta</span>}</td>
                <td className="pr-2">{j.efectivo ? <span className="rounded bg-ranch-crema px-1.5 py-0.5 text-xs font-semibold">💵 Efectivo</span> : j.bancoCodigo ? BANCOS[j.bancoCodigo] ?? j.bancoCodigo : <span className="text-amber-700">falta</span>}</td>
                <td className="pr-2">{j.numeroCuenta ?? <span className="text-amber-700">falta</span>}</td>
                <td className="pr-2">{j.tipoTransaccion ? TIPOS_CUENTA[j.tipoTransaccion] ?? "" : ""}</td>
                <td className="pr-2">{j.telefono ?? ""}</td>
                <td className="pr-2 text-right">{j.ultimoValor ? formatearCOP(j.ultimoValor) : "—"}</td>
                <td className="text-right">
                  <button onClick={() => setFicha({ id: j.id, nombre: j.nombre, documento: j.documento ?? "", efectivo: j.efectivo, bancoCodigo: j.bancoCodigo, numeroCuenta: j.numeroCuenta ?? "", tipoTransaccion: j.tipoTransaccion ?? 37, telefono: j.telefono ?? "", activo: j.activo })} className="text-xs text-ranch-marron underline">editar</button>
                </td>
              </tr>
            ))}
            {!filas.length && <tr><td colSpan={8} className="py-3 text-ranch-marron/50 normal-case">Sin jornaleros registrados.</td></tr>}
          </tbody>
        </table>
      </section>
    </main>
  );
}
