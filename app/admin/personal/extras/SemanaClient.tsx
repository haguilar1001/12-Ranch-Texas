"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cerrarSemana, pagarSemana, anularLiquidacion } from "./actions";
import { sumarDias, type FilaLiquidacion } from "@/lib/extras/extras";
import { formatearCOP } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";
import { formatearNumero } from "@/lib/dinero/numero";

const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const corta = (f: string) => fechaAMD(f);
const miles = (v: number) => (v ? formatearNumero((v / 1000), { max: 3 }) : "");

interface Liq { id: string; estado: string; total: number; personas: number; jornadas: number; numeroP3: number | null; numeroL15: number | null; pagadaEn: string | null; gastoId: string | null; cuentaPago: string | null; origen: string | null }

export default function SemanaClient({ hoy, lunes, dias, calc, liquidacion, sinLiquidar, recientes, cuentas, faltanDatos }: {
  hoy: string; lunes: string; dias: { fecha: string; festivo: string | null }[];
  calc: { filas: FilaLiquidacion[]; porDia: Record<string, number>; porArea: { area: string; personas: number; total: number }[]; total: number; jornadas: number };
  liquidacion: Liq | null; sinLiquidar: number; recientes: { lunes: string; estado: string; total: number }[];
  cuentas: { id: string; nombre: string }[]; faltanDatos: { nombre: string; faltan: string[] }[];
}) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [pago, setPago] = useState({ abierto: false, cuenta: cuentas[0]?.id ?? "", fecha: hoy });
  const [anular, setAnular] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const domingo = sumarDias(lunes, 6);
  const estado = liquidacion?.estado ?? (calc.total ? "abierta" : "sin jornadas");
  const filas = calc.filas.filter((f) => !busca || f.nombre.toLowerCase().includes(busca.toLowerCase()));

  async function correr(p: Promise<{ ok: boolean; error?: string; aviso?: string }>, ok: string) {
    setOcupado(true);
    const r = await p;
    setOcupado(false);
    if (r.ok) { setMsg({ ok: true, t: r.aviso ? `${ok} ${r.aviso}` : ok }); setPago((x) => ({ ...x, abierto: false })); setAnular(null); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  const archivo = (tipo: string) => `/admin/personal/extras/archivo?liq=${liquidacion?.id}&tipo=${tipo}`;
  const colorEstado = (e: string) => (e === "pagada" ? "bg-ranch-verde text-white" : e === "cerrada" ? "bg-ranch-dorado text-ranch-marron-oscuro" : e === "abierta" ? "bg-amber-100 text-amber-900" : "bg-ranch-marron/10 text-ranch-marron/50");

  return (
    <main className="mx-auto max-w-[96rem] p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Extras · semana</h1>
        <span className="flex gap-3 text-sm">
          <Link href={`/admin/personal/extras/jornadas?fecha=${hoy}`} className="text-ranch-marron underline">+ Registrar jornadas</Link>
          <Link href="/admin/personal/extras/trabajadores" className="text-ranch-marron underline">Trabajadores</Link>
        </span>
      </div>
      <p className="mb-3 text-sm text-ranch-marron/60">Lo que se le debe a cada extra por los días trabajados, de lunes a domingo. Al cerrar la semana queda el gasto en Nómina › Personal extra; al pagarla sale de Tesorería.</p>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {recientes.slice().reverse().map((r) => (
          <Link key={r.lunes} href={`?semana=${r.lunes}`} className={`rounded-lg border px-2.5 py-1 text-xs ${r.lunes === lunes ? "border-ranch-marron bg-ranch-marron text-ranch-crema" : "border-ranch-marron/20 bg-white text-ranch-marron"}`}>
            <b>{corta(r.lunes)}</b>
            <span className={`ml-1 rounded px-1 ${r.lunes === lunes ? "" : colorEstado(r.estado)}`}>{r.estado === "sin jornadas" ? "—" : r.estado}</span>
          </Link>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={`?semana=${sumarDias(lunes, -7)}`} className="rounded border bg-white px-2 py-1">‹</Link>
        <span className="text-lg font-bold text-ranch-marron">Semana del {corta(lunes)} al {corta(domingo)}</span>
        <Link href={`?semana=${sumarDias(lunes, 7)}`} className="rounded border bg-white px-2 py-1">›</Link>
        <span className={`rounded-full px-3 py-1 text-xs font-bold uppercase ${colorEstado(estado)}`}>{estado}</span>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([["Total de la semana", formatearCOP(liquidacion?.total ?? calc.total)], ["Personas", String(liquidacion?.personas ?? calc.filas.length)], ["Jornadas", String(liquidacion?.jornadas ?? calc.jornadas)], ["Promedio por persona", calc.filas.length ? formatearCOP(Math.round(calc.total / calc.filas.length)) : "—"]] as [string, string][]).map(([l, v]) => (
          <div key={l} className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-3"><p className="text-xs uppercase text-ranch-marron/60">{l}</p><p className="text-2xl font-black text-ranch-marron">{v}</p></div>
        ))}
      </div>

      {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}
      {sinLiquidar > 0 && <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">⚠ Hay {sinLiquidar} jornada(s) registradas después de cerrar: no están en la liquidación. Anula la liquidación y ciérrala de nuevo para incluirlas.</p>}

      {/* Acciones según el estado */}
      <section className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        {estado === "abierta" && (
          <>
            <button disabled={ocupado} onClick={() => correr(cerrarSemana(lunes), "Semana cerrada: quedó el gasto por pagar.")} className="rounded-lg bg-ranch-marron px-4 py-2 font-semibold text-ranch-crema disabled:opacity-40">🔒 Cerrar semana y liquidar {formatearCOP(calc.total)}</button>
            <span className="text-xs text-ranch-marron/60">Después de cerrar no se pueden agregar ni anular jornadas de esta semana.</span>
          </>
        )}
        {liquidacion && (
          <>
            {liquidacion.estado === "cerrada" && !pago.abierto && <button onClick={() => setPago((x) => ({ ...x, abierto: true }))} className="rounded-lg bg-ranch-verde px-4 py-2 font-semibold text-white">💸 Pagar {formatearCOP(liquidacion.total)}</button>}
            {liquidacion.estado === "cerrada" && pago.abierto && (
              cuentas.length ? (
                <span className="flex flex-wrap items-end gap-2">
                  <label className="text-xs">Desde la cuenta<br /><select value={pago.cuenta} onChange={(e) => setPago((x) => ({ ...x, cuenta: e.target.value }))} className="rounded border px-2 py-1 text-sm">{cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
                  <label className="text-xs">Fecha del pago<br /><input type="date" value={pago.fecha} max={hoy} onChange={(e) => setPago((x) => ({ ...x, fecha: e.target.value }))} className="rounded border px-2 py-1 text-sm" /></label>
                  <button disabled={ocupado} onClick={() => correr(pagarSemana(liquidacion.id, pago.cuenta, pago.fecha), "Semana pagada.")} className="rounded-lg bg-ranch-verde px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">Confirmar pago</button>
                  <button onClick={() => setPago((x) => ({ ...x, abierto: false }))} className="rounded-lg border px-3 py-1.5 text-sm">Cancelar</button>
                </span>
              ) : <span className="text-sm">Primero crea las cuentas en <Link href="/admin/tesoreria" className="underline">Tesorería</Link>.</span>
            )}
            {liquidacion.estado === "pagada" && <span className="text-sm text-ranch-verde">✔ Pagada el {liquidacion.pagadaEn}{liquidacion.cuentaPago ? ` desde ${liquidacion.cuentaPago}` : ""}</span>}
            <span className="mx-1 text-ranch-marron/20">|</span>
            <a href={archivo("pab")} className="rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-sm">⬇ Pago Bancolombia (PAB)</a>
            <a href={archivo("p3")} className="rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-sm">⬇ Plano P-3{liquidacion.numeroP3 ? ` (${liquidacion.numeroP3})` : ""}</a>
            <a href={archivo("l15")} className="rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-sm">⬇ Plano L-15{liquidacion.numeroL15 ? ` (${liquidacion.numeroL15})` : ""}</a>
            <a href={archivo("detalle")} className="rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-sm">⬇ Detalle</a>
            <span className="ml-auto">
              {anular === null ? (
                <button onClick={() => setAnular("")} className="rounded border border-red-300 px-2 py-1 text-xs text-red-600">Anular liquidación</button>
              ) : (
                <span className="flex gap-1">
                  <input autoFocus value={anular} onChange={(e) => setAnular(e.target.value)} placeholder="Motivo" className="w-40 rounded border px-1 py-0.5 text-xs" />
                  <button disabled={ocupado} onClick={() => correr(anularLiquidacion(liquidacion.id, anular), "Liquidación anulada: las jornadas quedaron abiertas.")} className="rounded bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">Anular</button>
                  <button onClick={() => setAnular(null)} className="rounded border px-2 py-0.5 text-xs">✕</button>
                </span>
              )}
            </span>
          </>
        )}
        {estado === "sin jornadas" && <span className="text-sm text-ranch-marron/50">No hay jornadas registradas esta semana. <Link href={`/admin/personal/extras/jornadas?fecha=${lunes <= hoy ? (domingo < hoy ? domingo : hoy) : hoy}`} className="underline">Registrar</Link></span>}
      </section>

      {faltanDatos.length > 0 && (
        <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          ⚠ {faltanDatos.length} persona(s) sin datos completos para la transferencia: {faltanDatos.slice(0, 8).map((f) => `${f.nombre} (${f.faltan.join(", ")})`).join("; ")}{faltanDatos.length > 8 ? "…" : ""}. <Link href="/admin/personal/extras/trabajadores?ver=incompletos" className="font-semibold underline">Completarlos</Link>
        </p>
      )}

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-4">
        <div className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3 lg:col-span-3">
          <div className="mb-2 flex items-center gap-2">
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar persona…" className="sin-mayusculas w-56 rounded border px-2 py-1 text-sm" />
            <span className="ml-auto text-xs text-ranch-marron/50">Valores en miles de pesos</span>
          </div>
          <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
            <thead>
              <tr className="text-xs uppercase text-ranch-marron/50">
                <th className="py-1 text-left">Persona</th>
                {dias.map((d, i) => (
                  <th key={d.fecha} className={`px-1 text-right ${i === 6 || d.festivo ? "text-red-700" : ""}`} title={d.festivo ?? undefined}>
                    <Link href={`/admin/personal/extras/jornadas?fecha=${d.fecha}`} className="hover:underline">{DIAS[i]} {Number(d.fecha.slice(8, 10))}{d.festivo ? " ★" : ""}</Link>
                  </th>
                ))}
                <th className="px-1 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.empleadoId} className="border-t border-ranch-marron/10">
                  <td className="py-0.5">{f.nombre}<span className="ml-2 text-[11px] text-ranch-marron/50">{f.area ?? "—"} · {f.cargos.join(", ")}</span></td>
                  {dias.map((d) => <td key={d.fecha} className="px-1 text-right tabular-nums">{miles(f.dias[d.fecha] ?? 0)}</td>)}
                  <td className="px-1 text-right font-bold tabular-nums">{formatearCOP(f.total)}</td>
                </tr>
              ))}
              {!filas.length && <tr><td colSpan={9} className="py-3 text-ranch-marron/40 normal-case">Sin jornadas.</td></tr>}
            </tbody>
            {calc.filas.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-ranch-marron/30 font-bold">
                  <td className="py-0.5">Total por día</td>
                  {dias.map((d) => <td key={d.fecha} className="px-1 text-right tabular-nums">{miles(calc.porDia[d.fecha] ?? 0)}</td>)}
                  <td className="px-1 text-right tabular-nums">{formatearCOP(calc.total)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <div className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
          <h2 className="mb-2 font-bold text-ranch-marron">Por área</h2>
          <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
            <tbody>
              {calc.porArea.map((a) => (
                <tr key={a.area} className="border-t border-ranch-marron/10"><td className="py-0.5">{a.area}<span className="ml-2 text-xs text-ranch-marron/50">{a.personas} persona(s)</span></td><td className="text-right font-semibold">{formatearCOP(a.total)}</td></tr>
              ))}
            </tbody>
          </table>
          {dias.some((d) => d.festivo) && <p className="mt-3 text-xs text-red-700">★ {dias.filter((d) => d.festivo).map((d) => `${corta(d.fecha)}: ${d.festivo}`).join(" · ")} — se paga tarifa de domingo/festivo.</p>}
        </div>
      </div>
    </main>
  );
}
