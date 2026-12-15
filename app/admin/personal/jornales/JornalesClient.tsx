"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { registrarJornal, anularJornal, cerrarSemanaJornales, pagarSemanaJornales, anularSemanaJornales } from "./actions";
import { sumarDias } from "@/lib/extras/extras";
import { ETIQUETA_UNIDAD, type FilaJornales, type UnidadJornal } from "@/lib/jornales/jornales";
import type { JornalVista, Jornalero } from "@/lib/jornales/jornales-bd";
import FichaJornalero from "./FichaJornalero";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";
import { formatearNumero } from "@/lib/dinero/numero";

const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const corta = (f: string) => fechaAMD(f);
const miles = (v: number) => (v ? formatearNumero((v / 1000), { max: 3 }) : "");

interface Liq { id: string; estado: string; total: number; personas: number; jornales: number; pagadaEn: string | null; cuentaPago: string | null }
const etiqueta = (j: { nombre: string; documento: string | null }) => `${j.nombre}${j.documento ? ` · CC ${j.documento}` : ""}`;

export default function JornalesClient({ hoy, lunes, dias, jornales, resumen, liquidacion, sinLiquidar, conocidos, recientes, cuentas, faltanDatos }: {
  hoy: string; lunes: string; dias: { fecha: string; festivo: string | null }[]; jornales: JornalVista[];
  resumen: { filas: FilaJornales[]; porDia: number[]; porUnidad: { unidad: string; total: number }[]; total: number; jornales: number };
  liquidacion: Liq | null; sinLiquidar: number; conocidos: Jornalero[]; recientes: { lunes: string; estado: string; total: number }[];
  cuentas: { id: string; nombre: string }[]; faltanDatos: { nombre: string; faltan: string[] }[];
}) {
  const router = useRouter();
  const domingo = sumarDias(lunes, 6);
  const diasHabiles = dias.filter((d) => d.fecha <= hoy);
  const vacio = { fecha: diasHabiles.at(-1)?.fecha ?? lunes, texto: "", empleadoId: "", valor: "", descripcion: "", unidad: "parque" as UnidadJornal };
  const [f, setF] = useState(vacio);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [pago, setPago] = useState({ abierto: false, cuenta: cuentas[0]?.id ?? "", fecha: hoy });
  const [anular, setAnular] = useState<{ id: string | "semana"; motivo: string } | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [nuevos, setNuevos] = useState<{ id: string; nombre: string }[]>([]);
  const registrado = conocidos.find((c) => c.id === f.empleadoId);
  const elegido = registrado ?? nuevos.find((c) => c.id === f.empleadoId);
  const cerrada = !!liquidacion;
  const estado = liquidacion?.estado ?? (resumen.total ? "abierta" : "sin jornales");

  async function correr(p: Promise<{ ok: boolean; error?: string; aviso?: string }>, ok: string) {
    setOcupado(true);
    const r = await p;
    setOcupado(false);
    if (r.ok) { setMsg({ ok: true, t: r.aviso ? `${ok} ${r.aviso}` : ok }); setPago((x) => ({ ...x, abierto: false })); setAnular(null); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
    return r.ok;
  }

  // Al escoger un jornalero registrado se traen su último valor del día y su unidad.
  function escogerJornalero(texto: string) {
    const t = texto.trim().toUpperCase();
    const ced = t.replace(/\D/g, "");
    const c = conocidos.find((x) => etiqueta(x) === t || x.nombre === t || (!!x.documento && ced.length >= 5 && x.documento === ced));
    setF((p) => ({ ...p, texto, empleadoId: c?.id ?? "", ...(c?.ultimoValor ? { valor: String(c.ultimoValor) } : {}), ...(c?.ultimaUnidad ? { unidad: c.ultimaUnidad as UnidadJornal } : {}) }));
  }

  async function anotar() {
    const ok = await correr(registrarJornal({ fecha: f.fecha, empleadoId: f.empleadoId, valor: parseCOP(f.valor), descripcion: f.descripcion, unidad: f.unidad }), "Jornal anotado.");
    // Se quedan el día, el valor y la unidad para anotar rápido al siguiente.
    if (ok) setF((p) => ({ ...p, texto: "", empleadoId: "", descripcion: "" }));
  }

  const colorEstado = (e: string) => (e === "pagada" ? "bg-ranch-verde text-white" : e === "cerrada" ? "bg-ranch-dorado text-ranch-marron-oscuro" : e === "abierta" ? "bg-amber-100 text-amber-900" : "bg-ranch-marron/10 text-ranch-marron/50");
  const campo = "w-full rounded-lg border border-ranch-marron/30 px-3 py-2";

  return (
    <main className="mx-auto max-w-[96rem] p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Jornales · semana</h1>
        <span className="flex gap-3 text-sm print:hidden">
          <Link href="/admin/personal/jornales/jornaleros" className="text-ranch-marron underline">Jornaleros</Link>
          <button onClick={() => window.print()} className="text-ranch-marron underline">🖨️ Imprimir planilla</button>
        </span>
      </div>
      <p className="mb-3 text-sm text-ranch-marron/60 print:hidden">
        Jornaleros por día: nombre, valor del día y qué hicieron. Al cerrar la semana (lunes a domingo) queda el gasto en <b>Mantenimiento</b> del
        Parque o de la Granja, según cada jornal. Se paga en efectivo (con la planilla firmada) o por banco (con el archivo de Bancolombia), y el pago se registra desde la cuenta en Tesorería.
      </p>

      <div className="mb-3 flex flex-wrap gap-1.5 print:hidden">
        {recientes.slice().reverse().map((r) => (
          <Link key={r.lunes} href={`?semana=${r.lunes}`} className={`rounded-lg border px-2.5 py-1 text-xs ${r.lunes === lunes ? "border-ranch-marron bg-ranch-marron text-ranch-crema" : "border-ranch-marron/20 bg-white text-ranch-marron"}`}>
            <b>{corta(r.lunes)}</b>
            <span className={`ml-1 rounded px-1 ${r.lunes === lunes ? "" : colorEstado(r.estado)}`}>{r.estado === "sin jornales" ? "—" : r.estado}</span>
          </Link>
        ))}
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <span className="text-lg font-bold text-ranch-marron">Semana del {corta(lunes)} al {corta(domingo)}</span>
        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${colorEstado(estado)}`}>{estado}</span>
        {liquidacion?.estado === "pagada" && <span className="text-xs text-ranch-marron/60">pagada el {liquidacion.pagadaEn}{liquidacion.cuentaPago ? ` desde ${liquidacion.cuentaPago}` : ""}</span>}
      </div>

      {msg && <p className={`mb-3 rounded-lg px-3 py-2 text-sm print:hidden ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      {/* Anotar */}
      {!cerrada && diasHabiles.length > 0 && (
        <section className="mb-4 rounded-2xl border-2 border-ranch-marron/15 bg-white p-4 print:hidden">
          <h2 className="mb-3 font-bold text-ranch-marron">Anotar jornal</h2>
          {registrando && (
            <div className="mb-3">
              <FichaJornalero
                inicial={{ id: null, nombre: /\d{5,}/.test(f.texto) ? "" : f.texto, documento: /^\d+$/.test(f.texto.trim()) ? f.texto.trim() : "", efectivo: true, bancoCodigo: null, numeroCuenta: "", tipoTransaccion: 37, telefono: "", activo: true }}
                onGuardado={(id, nombre, aviso) => { setNuevos((x) => [...x, { id, nombre }]); setF((p) => ({ ...p, empleadoId: id, texto: nombre })); setRegistrando(false); setMsg({ ok: true, t: aviso ?? `${nombre} registrado.` }); router.refresh(); }}
                onCancelar={() => setRegistrando(false)}
              />
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-[9rem_1.6fr_0.4fr_9rem_11rem]">
            <label className="text-xs text-ranch-marron/60">Día
              <select className={`${campo} mt-1`} value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })}>
                {diasHabiles.map((d) => <option key={d.fecha} value={d.fecha}>{DIAS[dias.indexOf(d)]} {corta(d.fecha)}{d.festivo ? " (festivo)" : ""}</option>)}
              </select>
            </label>
            <label className="text-xs text-ranch-marron/60 md:col-span-2">Jornalero (nombre o cédula)
              <input className={`${campo} mt-1 ${f.empleadoId ? "border-ranch-verde" : ""}`} list="jornaleros" value={f.texto} onChange={(e) => escogerJornalero(e.target.value)} placeholder="Escribe el nombre o la cédula" />
              <datalist id="jornaleros">{conocidos.filter((c) => c.activo).map((c) => <option key={c.id} value={etiqueta(c)} />)}</datalist>
              <span className="mt-0.5 block">
                {elegido
                  ? (registrado?.faltan.length
                    ? <span className="text-amber-700">⚠️ le falta {registrado.faltan.join(", ")} para pagarle: complétalo en Jornaleros</span>
                    : <span className="text-ranch-verde">✓ registrado</span>)
                  : <button type="button" onClick={() => setRegistrando(true)} className="text-ranch-marron underline">＋ Registrar jornalero nuevo (con su cédula)</button>}
              </span>
            </label>
            <label className="text-xs text-ranch-marron/60">Valor del día
              <input className={`${campo} mt-1 text-right`} inputMode="numeric" value={f.valor ? formatearMiles(parseCOP(f.valor)) : ""} onChange={(e) => setF({ ...f, valor: e.target.value })} placeholder="$" />
            </label>
            <div className="text-xs text-ranch-marron/60">Para
              <div className="mt-1 flex overflow-hidden rounded-lg border border-ranch-marron/30">
                {(["parque", "granja"] as UnidadJornal[]).map((u) => (
                  <button key={u} type="button" onClick={() => setF({ ...f, unidad: u })} className={`flex-1 px-3 py-2 text-sm ${f.unidad === u ? "bg-ranch-marron font-semibold text-ranch-crema" : "bg-white text-ranch-marron"}`}>{ETIQUETA_UNIDAD[u]}</button>
                ))}
              </div>
            </div>
            <label className="text-xs text-ranch-marron/60 md:col-span-4">Qué hizo
              <input className={`${campo} mt-1`} value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") anotar(); }} placeholder="Ej. pintó la cerca del corral, limpió el lago…" />
            </label>
            <div className="flex items-end">
              <button onClick={anotar} disabled={ocupado} className="w-full rounded-lg bg-ranch-marron px-4 py-2 font-semibold text-ranch-crema disabled:opacity-50">Anotar</button>
            </div>
          </div>
          <p className="mt-2 text-xs text-ranch-marron/50">Mantenimiento del {ETIQUETA_UNIDAD[f.unidad]}. Al anotar se quedan el día, el valor y la unidad para seguir con el siguiente.</p>
        </section>
      )}

      {/* Resumen por persona */}
      <section className="mb-4 overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead>
            <tr className="border-b-2 border-ranch-marron/20 text-xs uppercase text-ranch-marron/50">
              <th className="py-1 text-left">Jornalero</th><th className="text-left">Cédula</th>
              {dias.map((d, i) => <th key={d.fecha} className={`px-2 text-right ${d.festivo || i === 6 ? "text-red-700" : ""}`}>{DIAS[i]} {Number(d.fecha.slice(8))}</th>)}
              <th className="px-2 text-right">Días</th><th className="px-2 text-right">Total</th><th className="hidden w-40 px-2 text-left print:table-cell">Firma</th>
            </tr>
          </thead>
          <tbody>
            {resumen.filas.map((r) => (
              <tr key={r.empleadoId} className="border-b border-ranch-marron/10">
                <td className="py-0.5 pr-2 font-semibold">{r.nombre}</td>
                <td className="pr-2 text-ranch-marron/60">{r.documento ?? "—"}</td>
                {r.porDia.map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{miles(v)}</td>)}
                <td className="px-2 text-right">{r.dias}</td>
                <td className="px-2 text-right font-bold tabular-nums">{formatearCOP(r.total)}</td>
                <td className="hidden border-b border-ranch-marron/40 print:table-cell"></td>
              </tr>
            ))}
            {!resumen.filas.length && <tr><td colSpan={dias.length + 5} className="py-3 text-ranch-marron/50 normal-case">Sin jornales esta semana.</td></tr>}
          </tbody>
          {resumen.filas.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-ranch-marron/30 bg-ranch-crema font-black">
                <td className="py-1" colSpan={2}>Total · {resumen.filas.length} personas · {resumen.jornales} jornales</td>
                {resumen.porDia.map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{miles(v)}</td>)}
                <td></td>
                <td className="px-2 text-right">{formatearCOP(resumen.total)}</td>
                <td className="hidden print:table-cell"></td>
              </tr>
            </tfoot>
          )}
        </table>
        {resumen.porUnidad.length > 0 && (
          <p className="mt-2 text-xs text-ranch-marron/70">Miles de pesos por día. Mantenimiento: {resumen.porUnidad.map((u) => `${ETIQUETA_UNIDAD[u.unidad as UnidadJornal]} ${formatearCOP(u.total)}`).join(" · ")}</p>
        )}
      </section>

      {liquidacion && (
        <section className="mb-3 flex flex-wrap items-center gap-3 text-sm print:hidden">
          <a href={`/admin/personal/jornales/archivo?liq=${liquidacion.id}&tipo=pab`} className="rounded-lg border border-ranch-marron/20 bg-white px-3 py-1.5 font-semibold text-ranch-marron">⬇ Archivo de pago Bancolombia</a>
          <a href={`/admin/personal/jornales/archivo?liq=${liquidacion.id}&tipo=detalle`} className="rounded-lg border border-ranch-marron/20 bg-white px-3 py-1.5 text-ranch-marron">⬇ Detalle (Excel)</a>
          <span className="text-xs text-ranch-marron/50">El NIT pagador y la cuenta a debitar son los de <Link href="/admin/personal/extras/configuracion" className="underline">Configuración de extras</Link>.</span>
        </section>
      )}
      {faltanDatos.length > 0 && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 print:hidden">
          ⚠️ Para pagar faltan datos: {faltanDatos.map((b) => `${b.nombre} (${b.faltan.join(", ")})`).join("; ")}. <Link href="/admin/personal/jornales/jornaleros" className="underline">Complétalos en Jornaleros</Link>.
        </p>
      )}

      {/* Acciones de la semana */}
      <section className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        {!cerrada && sinLiquidar > 0 && (
          domingo <= hoy
            ? <button disabled={ocupado} onClick={() => correr(cerrarSemanaJornales(lunes), "Semana cerrada: el gasto quedó por pagar.")} className="rounded-lg bg-ranch-dorado px-4 py-2 font-semibold text-ranch-marron-oscuro disabled:opacity-50">Cerrar semana ({formatearCOP(resumen.total)})</button>
            : <span className="text-xs text-ranch-marron/60">La semana se cierra cuando termine, el domingo {corta(domingo)}.</span>
        )}
        {liquidacion?.estado === "cerrada" && (
          pago.abierto ? (
            <span className="flex flex-wrap items-center gap-2 rounded-lg border border-ranch-marron/20 bg-white p-2">
              <select value={pago.cuenta} onChange={(e) => setPago({ ...pago, cuenta: e.target.value })} className="rounded border px-2 py-1 text-sm">
                {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
              <input type="date" max={hoy} value={pago.fecha} onChange={(e) => setPago({ ...pago, fecha: e.target.value })} className="rounded border px-2 py-1 text-sm" />
              <button disabled={ocupado || !pago.cuenta} onClick={() => correr(pagarSemanaJornales(liquidacion.id, pago.cuenta, pago.fecha), "Semana pagada.")} className="rounded bg-ranch-verde px-3 py-1 text-sm font-semibold text-white disabled:opacity-50">Pagar {formatearCOP(liquidacion.total)}</button>
              <button onClick={() => setPago({ ...pago, abierto: false })} className="text-red-600">✕</button>
            </span>
          ) : cuentas.length
            ? <button onClick={() => setPago({ ...pago, abierto: true })} className="rounded-lg bg-ranch-verde px-4 py-2 font-semibold text-white">Pagar semana</button>
            : <span className="text-xs text-ranch-marron/60">Para pagar desde aquí crea las cuentas en <Link href="/admin/tesoreria" className="underline">Tesorería</Link>; o págala en <Link href="/admin/cxp" className="underline">Cuentas por pagar</Link>.</span>
        )}
        {liquidacion && (
          anular?.id === "semana" ? (
            <span className="flex items-center gap-1">
              <input value={anular.motivo} onChange={(e) => setAnular({ id: "semana", motivo: e.target.value })} placeholder="Motivo" className="rounded border px-2 py-1 text-sm" />
              <button disabled={ocupado} onClick={() => correr(anularSemanaJornales(liquidacion.id, anular.motivo), "Liquidación anulada: los jornales quedan para corregir.")} className="rounded bg-red-600 px-3 py-1 text-sm text-white">Anular</button>
              <button onClick={() => setAnular(null)} className="text-red-600">✕</button>
            </span>
          ) : <button onClick={() => setAnular({ id: "semana", motivo: "" })} className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-700">Anular liquidación</button>
        )}
      </section>

      {/* Detalle */}
      <section className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <h2 className="mb-2 font-bold text-ranch-marron">Qué hizo cada uno</h2>
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Día</th><th>Jornalero</th><th>Para</th><th>Qué hizo</th><th className="text-right">Valor</th><th className="print:hidden"></th></tr></thead>
          <tbody>
            {jornales.map((j) => (
              <tr key={j.id} className="border-t border-ranch-marron/10 align-top">
                <td className="whitespace-nowrap py-0.5 pr-2">{DIAS[dias.findIndex((d) => d.fecha === j.fecha)]} {corta(j.fecha)}</td>
                <td className="whitespace-nowrap pr-2">{j.nombre}</td>
                <td className="pr-2">{ETIQUETA_UNIDAD[j.unidad as UnidadJornal] ?? j.unidad}</td>
                <td className="pr-2">{j.descripcion}</td>
                <td className="whitespace-nowrap text-right tabular-nums">{formatearCOP(j.valor)}</td>
                <td className="pl-2 text-right print:hidden">
                  {!j.liquidado && (anular?.id === j.id ? (
                    <span className="flex justify-end gap-1">
                      <input value={anular.motivo} onChange={(e) => setAnular({ id: j.id, motivo: e.target.value })} placeholder="Motivo" className="w-32 rounded border px-1 py-0.5 text-xs" />
                      <button disabled={ocupado} onClick={() => correr(anularJornal(j.id, anular.motivo), "Jornal anulado.")} className="rounded bg-red-600 px-2 py-0.5 text-xs text-white">Anular</button>
                      <button onClick={() => setAnular(null)} className="text-red-600">✕</button>
                    </span>
                  ) : <button onClick={() => setAnular({ id: j.id, motivo: "" })} className="text-xs text-red-700 underline">anular</button>)}
                </td>
              </tr>
            ))}
            {!jornales.length && <tr><td colSpan={6} className="py-2 text-ranch-marron/50 normal-case">—</td></tr>}
          </tbody>
        </table>
      </section>
    </main>
  );
}
