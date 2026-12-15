"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { registrarMovimiento, registrarTraslado, anularMovimiento } from "../actions";
import { CATEGORIAS_MANUALES, ETIQUETA_CATEGORIA, TIPOS_CUENTA, type CategoriaMov, type TipoMov, type TipoCuenta } from "@/lib/tesoreria/tesoreria";
import type { FilaExtracto } from "@/lib/tesoreria/tesoreria-bd";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";

interface Cuenta { id: string; nombre: string; tipo: TipoCuenta; saldo: number; fechaInicial: string; saldoInicial: number }
interface Extracto { saldoAnterior: number; filas: FilaExtracto[]; ingresos: number; egresos: number; saldoFinal: number; abreEnEsteMes: boolean }

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export default function MovimientosClient({ hoy, mes, cuentas, cuentaId, extracto }: { hoy: string; mes: string; cuentas: Cuenta[]; cuentaId: string; extracto: Extracto }) {
  const router = useRouter();
  const cuenta = cuentas.find((c) => c.id === cuentaId)!;
  const [modo, setModo] = useState<"ingreso" | "egreso" | "traslado" | null>(null);
  const [f, setF] = useState({ categoria: "", fecha: hoy, valor: "", concepto: "", tercero: "", referencia: "", destino: "" });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [anulando, setAnulando] = useState<{ id: string; motivo: string } | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const url = (c: string, m: string) => `?cuenta=${c}&mes=${m}`;
  const [a, m] = mes.split("-").map(Number);
  const mesAnt = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
  const mesSig = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;

  function abrir(x: "ingreso" | "egreso" | "traslado") {
    setMsg(null);
    setModo(x);
    setF({ categoria: x === "traslado" ? "" : CATEGORIAS_MANUALES[x][0], fecha: hoy, valor: "", concepto: "", tercero: "", referencia: "", destino: "" });
  }

  async function guardar() {
    if (!modo) return;
    setOcupado(true);
    const r = modo === "traslado"
      ? await registrarTraslado({ origenId: cuenta.id, destinoId: f.destino, fecha: f.fecha, valor: parseCOP(f.valor), concepto: f.concepto, referencia: f.referencia })
      : await registrarMovimiento({ cuentaId: cuenta.id, tipo: modo as TipoMov, categoria: f.categoria as CategoriaMov, fecha: f.fecha, valor: parseCOP(f.valor), concepto: f.concepto, tercero: f.tercero, referencia: f.referencia });
    setOcupado(false);
    if (r.ok) { setModo(null); setMsg({ ok: true, t: modo === "traslado" ? "Traslado registrado." : "Movimiento registrado." }); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  async function anular() {
    if (!anulando) return;
    const r = await anularMovimiento(anulando.id, anulando.motivo);
    if (r.ok) { setAnulando(null); setMsg({ ok: true, t: r.n && r.n > 1 ? `Anulados ${r.n} movimientos relacionados.` : "Movimiento anulado." }); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  const campo = "w-full rounded border px-2 py-1";
  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Movimientos de tesorería</h1>
        <Link href="/admin/tesoreria" className="text-sm text-ranch-marron underline">← Saldos y cuentas</Link>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">Extracto de cada cuenta mes a mes. Lo que llega de la taquilla se registra en &quot;Recibir de la taquilla&quot;.</p>

      <div className="mb-4 flex flex-wrap gap-2">
        {cuentas.map((c) => (
          <Link key={c.id} href={url(c.id, mes)} className={`rounded-xl px-3 py-2 text-sm ${c.id === cuenta.id ? "bg-ranch-marron text-ranch-crema" : "border border-ranch-marron/20 bg-white text-ranch-marron"}`}>
            <span className="mr-1">{TIPOS_CUENTA.find((t) => t.id === c.tipo)?.icono}</span>
            <b>{c.nombre}</b> <span className="opacity-70">{formatearCOP(c.saldo)}</span>
          </Link>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={url(cuenta.id, mesAnt)} className="rounded border bg-white px-2 py-1 text-sm">‹</Link>
        <span className="min-w-36 text-center font-bold capitalize text-ranch-marron">{MESES[m - 1]} {a}</span>
        <Link href={url(cuenta.id, mesSig)} className="rounded border bg-white px-2 py-1 text-sm">›</Link>
        <span className="ml-auto flex gap-2">
          <button onClick={() => abrir("ingreso")} className="rounded-lg bg-ranch-verde px-3 py-1.5 text-sm font-semibold text-white">+ Ingreso</button>
          <button onClick={() => abrir("egreso")} className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-semibold text-white">− Egreso</button>
          <button onClick={() => abrir("traslado")} className="rounded-lg bg-ranch-dorado px-3 py-1.5 text-sm font-semibold text-ranch-marron-oscuro">⇄ Traslado</button>
        </span>
      </div>

      {modo && (
        <section className="mb-4 rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
          <h2 className="mb-3 font-bold text-ranch-marron">
            {modo === "traslado" ? `Traslado desde ${cuenta.nombre}` : `${modo === "ingreso" ? "Ingreso a" : "Egreso de"} ${cuenta.nombre}`}
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {modo === "traslado" ? (
              <label className="text-sm"><span className="block text-ranch-marron/70">Hacia la cuenta</span>
                <select value={f.destino} onChange={(e) => set("destino", e.target.value)} className={campo}>
                  <option value="">— Escoge —</option>
                  {cuentas.filter((c) => c.id !== cuenta.id).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select></label>
            ) : (
              <label className="text-sm"><span className="block text-ranch-marron/70">Qué es</span>
                <select value={f.categoria} onChange={(e) => set("categoria", e.target.value)} className={campo}>
                  {CATEGORIAS_MANUALES[modo].map((c) => <option key={c} value={c}>{ETIQUETA_CATEGORIA[c]}</option>)}
                </select></label>
            )}
            <label className="text-sm"><span className="block text-ranch-marron/70">Fecha</span>
              <input type="date" value={f.fecha} min={cuenta.fechaInicial} max={hoy} onChange={(e) => set("fecha", e.target.value)} className={campo} /></label>
            <label className="text-sm"><span className="block text-ranch-marron/70">Valor</span>
              <input value={f.valor ? formatearMiles(parseCOP(f.valor)) : ""} onChange={(e) => set("valor", e.target.value)} inputMode="numeric" placeholder="0" className={`${campo} text-right`} /></label>
            <label className="text-sm sm:col-span-2"><span className="block text-ranch-marron/70">Concepto</span>
              <input value={f.concepto} onChange={(e) => set("concepto", e.target.value)} placeholder={modo === "traslado" ? "CONSIGNACIÓN EFECTIVO" : ""} className={campo} /></label>
            <label className="text-sm"><span className="block text-ranch-marron/70">Referencia / comprobante</span>
              <input value={f.referencia} onChange={(e) => set("referencia", e.target.value)} className={campo} /></label>
            {modo !== "traslado" && (
              <label className="text-sm sm:col-span-2"><span className="block text-ranch-marron/70">{modo === "ingreso" ? "De quién se recibió" : "A quién se le pagó"}</span>
                <input value={f.tercero} onChange={(e) => set("tercero", e.target.value)} className={campo} /></label>
            )}
          </div>
          {modo === "egreso" && <p className="mt-2 text-xs text-ranch-marron/60">Aquí van comisiones, ajustes y otros movimientos que no son gasto. Un <b>gasto</b> se registra en <Link href="/admin/egresos/rapido" className="underline">Gasto rápido de contado</Link> (o como factura en Registrar egresos) para que lleve su rubro y llegue al estado de resultados; desde ahí también sale de esta cuenta.</p>}
          <div className="mt-3 flex justify-end gap-2">
            <button onClick={() => setModo(null)} className="rounded-lg border px-4 py-1.5 text-sm">Cancelar</button>
            <button onClick={guardar} disabled={ocupado} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema disabled:opacity-50">{ocupado ? "Guardando…" : "Registrar"}</button>
          </div>
        </section>
      )}
      {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([["Saldo anterior", extracto.saldoAnterior, ""], ["Ingresos", extracto.ingresos, "text-ranch-verde"], ["Egresos", extracto.egresos, "text-red-700"], ["Saldo final", extracto.saldoFinal, ""]] as [string, number, string][]).map(([l, v, c]) => (
          <div key={l} className="rounded-xl border-2 border-ranch-marron/10 bg-white p-3">
            <p className="text-xs uppercase text-ranch-marron/50">{l}</p>
            <p className={`text-xl font-black ${c || (v < 0 ? "text-red-700" : "text-ranch-marron")}`}>{formatearCOP(v)}</p>
          </div>
        ))}
      </div>
      {extracto.abreEnEsteMes && <p className="mb-2 text-xs text-ranch-marron/60">La cuenta abre el {fechaAMD(cuenta.fechaInicial)} con saldo inicial de {formatearCOP(cuenta.saldoInicial)} (incluido en el saldo anterior).</p>}

      <div className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50">
            <th className="py-1">Fecha</th><th>Concepto</th><th>Qué es</th><th className="text-right">Ingreso</th><th className="text-right">Egreso</th><th className="text-right">Saldo</th><th></th>
          </tr></thead>
          <tbody>
            {extracto.filas.map((x) => (
              <tr key={x.id} className={`border-t border-ranch-marron/10 align-top ${x.anulado ? "text-ranch-marron/40" : ""}`}>
                <td className="whitespace-nowrap py-0.5">{fechaAMD(x.fecha)}</td>
                <td className={x.anulado ? "line-through" : ""}>
                  {x.concepto}
                  {(x.tercero || x.referencia) && <span className="ml-2 text-xs text-ranch-marron/50">{[x.tercero, x.referencia && `Ref. ${x.referencia}`].filter(Boolean).join(" · ")}</span>}
                  <span className="ml-2 text-xs text-ranch-marron/40">{x.creadoPor}</span>
                  {x.anulado && <span className="ml-2 text-xs no-underline">Anulado: {x.motivoAnulacion}</span>}
                </td>
                <td className="text-xs text-ranch-marron/70">{ETIQUETA_CATEGORIA[x.categoria]}</td>
                <td className="whitespace-nowrap text-right text-ranch-verde">{x.tipo === "ingreso" ? formatearCOP(x.valor) : ""}</td>
                <td className="whitespace-nowrap text-right text-red-700">{x.tipo === "egreso" ? formatearCOP(x.valor) : ""}</td>
                <td className="whitespace-nowrap text-right font-semibold">{x.anulado ? "" : formatearCOP(x.saldo)}</td>
                <td className="whitespace-nowrap text-right">
                  {!x.anulado && (anulando?.id === x.id ? (
                    <span className="flex justify-end gap-1">
                      <input autoFocus value={anulando.motivo} onChange={(e) => setAnulando({ id: x.id, motivo: e.target.value })} placeholder="Motivo" className="w-28 rounded border px-1 py-0.5 text-xs" />
                      <button onClick={anular} className="rounded bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">Anular</button>
                      <button onClick={() => setAnulando(null)} className="rounded border px-2 py-0.5 text-xs">✕</button>
                    </span>
                  ) : (
                    <button onClick={() => setAnulando({ id: x.id, motivo: "" })} className="rounded border border-red-300 px-2 py-0.5 text-xs text-red-600">Anular</button>
                  ))}
                </td>
              </tr>
            ))}
            {!extracto.filas.length && <tr><td colSpan={7} className="py-3 text-ranch-marron/40 normal-case">Sin movimientos en {MESES[m - 1]}.</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
