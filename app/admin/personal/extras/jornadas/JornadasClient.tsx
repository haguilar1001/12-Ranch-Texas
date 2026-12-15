"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { registrarJornada, anularJornada, copiarDia } from "../actions";
import { sumarDias, lunesDe } from "@/lib/extras/extras";
import type { JornadaVista } from "@/lib/extras/extras-bd";
import { formatearCOP } from "@/lib/dinero/cop";
import { personaExacta, personasParecidas } from "@/lib/extras/buscar";

interface Persona { id: string; nombre: string; documento: string | null; areaId: string | null; cargoId: string | null }
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

export default function JornadasClient({ hoy, fecha, festivo, tipo, cerrada, jornadas, personas, cargos, areas }: {
  hoy: string; fecha: string; festivo: string | null; tipo: "ordinario" | "domingo_festivo"; cerrada: string | null;
  jornadas: JornadaVista[]; personas: Persona[]; cargos: { id: string; nombre: string; valor: number | null }[]; areas: { id: string; nombre: string }[];
}) {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [cargo, setCargo] = useState("");
  const [area, setArea] = useState("");
  const [doble, setDoble] = useState(false);
  const [obs, setObs] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [anulando, setAnulando] = useState<{ id: string; motivo: string } | null>(null);
  const [origen, setOrigen] = useState(sumarDias(fecha, -7));
  const input = useRef<HTMLInputElement>(null);
  const etiqueta = (p: Persona) => `${p.nombre}${p.documento ? ` · ${p.documento}` : ""}`;
  const persona = personaExacta(texto, personas);
  const yaHoy = new Set(jornadas.map((j) => j.empleadoId));
  const parecidas = !persona && texto.trim().length >= 3 ? personasParecidas(texto, personas) : [];
  const total = jornadas.reduce((t, j) => t + j.valor, 0);
  const porCargo = useMemo(() => {
    const m = new Map<string, { n: number; v: number }>();
    for (const j of jornadas) { const a = m.get(j.cargo) ?? { n: 0, v: 0 }; a.n++; a.v += j.valor; m.set(j.cargo, a); }
    return [...m].sort((a, b) => b[1].v - a[1].v);
  }, [jornadas]);
  const diaNombre = DIAS[new Date(`${fecha}T12:00:00Z`).getUTCDay()];

  function escoger(t: string) {
    setTexto(t);
    const p = personaExacta(t, personas);
    if (p) { setCargo(p.cargoId ?? ""); setArea(p.areaId ?? ""); setMsg(null); }
  }

  async function agregar() {
    if (!persona) {
      setMsg({ ok: false, t: parecidas.length ? "Ese nombre no está escrito igual que en Trabajadores: toca la persona correcta debajo del nombre." : "No hay nadie con ese nombre o cédula en Trabajadores: créala allá primero." });
      return;
    }
    if (yaHoy.has(persona.id) && !doble) { setMsg({ ok: false, t: `${persona.nombre} ya tiene jornada este día. Si trabajó doble, marca «Doble jornada».` }); return; }
    const cargoId = cargo || persona.cargoId;
    if (!cargoId) { setMsg({ ok: false, t: "Escoge el cargo del día." }); return; }
    setOcupado(true);
    const r = await registrarJornada({ fecha, empleadoId: persona.id, cargoId, areaId: area || persona.areaId, observacion: obs, permitirDoble: doble });
    setOcupado(false);
    if (r.ok) {
      setMsg({ ok: true, t: `${persona.nombre} agregado.` });
      setTexto(""); setObs(""); setDoble(false);
      router.refresh();
      input.current?.focus();
    } else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  async function correr(p: Promise<{ ok: boolean; error?: string; n?: number }>, ok: (n?: number) => string) {
    setOcupado(true);
    const r = await p;
    setOcupado(false);
    if (r.ok) { setMsg({ ok: true, t: ok(r.n) }); setAnulando(null); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  const cargoSel = cargos.find((c) => c.id === (cargo || persona?.cargoId));
  const campo = "rounded border px-2 py-1.5 text-sm";
  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Jornadas de extras</h1>
        <Link href={`/admin/personal/extras?semana=${lunesDe(fecha)}`} className="text-sm text-ranch-marron underline">Ver la semana →</Link>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href={`?fecha=${sumarDias(fecha, -1)}`} className="rounded border bg-white px-2 py-1">‹</Link>
        <input type="date" value={fecha} max={hoy} onChange={(e) => router.push(`?fecha=${e.target.value}`)} className="rounded border px-2 py-1" />
        {fecha < hoy && <Link href={`?fecha=${sumarDias(fecha, 1)}`} className="rounded border bg-white px-2 py-1">›</Link>}
        <span className="font-bold capitalize text-ranch-marron">{diaNombre}</span>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${tipo === "domingo_festivo" ? "bg-red-100 text-red-800" : "bg-ranch-marron/10 text-ranch-marron"}`}>
          {festivo ? `Festivo: ${festivo}` : tipo === "domingo_festivo" ? "Domingo" : "Día ordinario"} · tarifa {tipo === "domingo_festivo" ? "domingo/festivo" : "ordinaria"}
        </span>
      </div>

      {cerrada ? (
        <p className="mb-3 rounded-lg border border-ranch-marron/20 bg-ranch-crema px-3 py-2 text-sm">🔒 Esta semana ya está {cerrada === "pagada" ? "pagada" : "liquidada"}: no se pueden agregar ni anular jornadas. Para corregir, anula la liquidación en la semana.</p>
      ) : (
        <section className="mb-4 rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <label className="text-xs sm:col-span-5">Persona
              <input ref={input} autoFocus list="extras-personas" value={texto} onChange={(e) => escoger(e.target.value)} onKeyDown={(e) => e.key === "Enter" && agregar()} placeholder="Escribe el nombre o la cédula" className={`${campo} w-full`} />
              <datalist id="extras-personas">{personas.filter((p) => doble || !yaHoy.has(p.id)).map((p) => <option key={p.id} value={etiqueta(p)} />)}</datalist>
              {persona && yaHoy.has(persona.id) && <span className="mt-0.5 block text-amber-700">⚠️ Ya tiene jornada este día{doble ? " · se agregará como doble jornada" : ""}</span>}
              {parecidas.length > 0 && (
                <span className="mt-1 flex flex-wrap items-center gap-1">
                  <span className="text-ranch-marron/60">¿Es…?</span>
                  {parecidas.map((p) => (
                    <button key={p.id} type="button" onClick={() => { escoger(etiqueta(p)); input.current?.focus(); }} className="rounded-full border border-ranch-marron/30 bg-ranch-crema px-2 py-0.5 text-ranch-marron">
                      {p.nombre}{yaHoy.has(p.id) ? " (ya tiene hoy)" : ""}
                    </button>
                  ))}
                </span>
              )}
            </label>
            <label className="text-xs sm:col-span-3">Cargo del día
              <select value={cargo} onChange={(e) => setCargo(e.target.value)} className={`${campo} w-full`}>
                <option value="">{persona?.cargoId ? "Su cargo habitual" : "Selecciona…"}</option>
                {cargos.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.valor !== null ? ` · ${formatearCOP(c.valor)}` : ""}</option>)}
              </select>
            </label>
            <label className="text-xs sm:col-span-2">Área
              <select value={area} onChange={(e) => setArea(e.target.value)} className={`${campo} w-full`}>
                <option value="">{persona?.areaId ? "Su área" : "—"}</option>
                {areas.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
              </select>
            </label>
            <div className="flex items-end sm:col-span-2">
              <button disabled={ocupado} onClick={agregar} className="w-full rounded-lg bg-ranch-marron px-3 py-2 text-sm font-semibold text-ranch-crema disabled:opacity-40">
                + Agregar{cargoSel?.valor ? ` ${formatearCOP(cargoSel.valor)}` : ""}
              </button>
            </div>
            <label className="text-xs sm:col-span-8">Observación (opcional)<input value={obs} onChange={(e) => setObs(e.target.value)} className={`${campo} w-full`} /></label>
            <label className="flex items-end gap-1 pb-2 text-xs sm:col-span-4"><input type="checkbox" checked={doble} onChange={(e) => setDoble(e.target.checked)} />Doble jornada (ya tiene una hoy)</label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ranch-marron/10 pt-3 text-sm">
            <span className="text-ranch-marron/70">Copiar las personas y cargos de otro día:</span>
            <input type="date" value={origen} max={hoy} onChange={(e) => setOrigen(e.target.value)} className="rounded border px-2 py-1" />
            <button disabled={ocupado} onClick={() => correr(copiarDia(origen, fecha), (n) => `Se copiaron ${n} jornada(s).`)} className="rounded-lg border border-ranch-marron/30 px-3 py-1">Copiar</button>
          </div>
        </section>
      )}
      {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      <section className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-bold text-ranch-marron">{jornadas.length} jornada(s) · {formatearCOP(total)}</h2>
          <span className="flex flex-wrap gap-1 text-xs">{porCargo.map(([c, a]) => <span key={c} className="rounded bg-ranch-crema px-2 py-0.5">{c} {a.n}</span>)}</span>
        </div>
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Persona</th><th>Cargo</th><th>Área</th><th className="text-right">Valor</th><th></th></tr></thead>
          <tbody>
            {jornadas.map((j) => (
              <tr key={j.id} className="border-t border-ranch-marron/10">
                <td className="py-0.5">{j.nombre}{j.observacion && <span className="ml-2 inline-block max-w-[260px] truncate align-bottom text-xs text-ranch-marron/50" title={j.observacion ?? undefined}>{j.observacion}</span>}</td>
                <td>{j.cargo}</td><td className="text-xs">{j.area ?? "—"}</td>
                <td className="text-right font-semibold">{formatearCOP(j.valor)}</td>
                <td className="text-right">
                  {!j.liquidada && !cerrada && (anulando?.id === j.id ? (
                    <span className="flex justify-end gap-1">
                      <input autoFocus value={anulando.motivo} onChange={(e) => setAnulando({ id: j.id, motivo: e.target.value })} placeholder="Motivo" className="w-28 rounded border px-1 py-0.5 text-xs" />
                      <button onClick={() => correr(anularJornada(j.id, anulando.motivo), () => "Jornada anulada.")} className="rounded bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">Anular</button>
                      <button onClick={() => setAnulando(null)} className="rounded border px-2 py-0.5 text-xs">✕</button>
                    </span>
                  ) : <button onClick={() => setAnulando({ id: j.id, motivo: "" })} className="rounded border border-red-300 px-2 py-0.5 text-xs text-red-600">Anular</button>)}
                </td>
              </tr>
            ))}
            {!jornadas.length && <tr><td colSpan={5} className="py-3 text-ranch-marron/40 normal-case">Nadie registrado este día.</td></tr>}
          </tbody>
        </table>
      </section>
    </main>
  );
}
