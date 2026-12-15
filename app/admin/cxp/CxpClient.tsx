"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { pagarFactura, anularPago, programarPago, cambiarVencimiento } from "./actions";
import { TRAMOS, diasEntre, type Tramo } from "@/lib/cxp/cxp";
import type { FacturaPorPagar } from "@/lib/cxp/cxp-bd";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";

interface Cuenta { id: string; nombre: string; saldo: number; fechaInicial: string }
type Accion = { id: string; tipo: "pagar" | "programar" | "vence" | "historial" };

const venceTexto = (vence: string, hoy: string) => {
  const d = diasEntre(hoy, vence);
  return d < 0 ? `Vencida hace ${-d} día${d === -1 ? "" : "s"}` : d === 0 ? "Vence hoy" : `En ${d} día${d === 1 ? "" : "s"}`;
};

export default function CxpClient({
  vista, hoy, tramoInicial, facturas, resumen, cuentas,
}: {
  vista: "todas" | "programacion"; hoy: string; tramoInicial: string | null; facturas: FacturaPorPagar[];
  resumen: Record<Tramo, { n: number; total: number }>; cuentas: Cuenta[];
}) {
  const router = useRouter();
  const [filtro, setFiltro] = useState<Tramo | null>(TRAMOS.some((t) => t.id === tramoInicial) ? (tramoInicial as Tramo) : null);
  const [busca, setBusca] = useState("");
  const [accion, setAccion] = useState<Accion | null>(null);
  const [f, setF] = useState({ cuenta: "", fecha: hoy, valor: "", referencia: "", vence: "", motivo: "" });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  const total = facturas.reduce((t, x) => t + x.saldo, 0);
  const visibles = facturas.filter((x) => (!filtro || x.tramo === filtro) && (!busca || `${x.proveedor} ${x.numero ?? ""} ${x.descripcion}`.toLowerCase().includes(busca.toLowerCase())));

  // Programación: por fecha y por cuenta (¿alcanza el saldo?).
  const programadas = facturas.filter((x) => x.programada).sort((a, b) => a.programada!.localeCompare(b.programada!));
  const porFecha = useMemo(() => {
    const m = new Map<string, FacturaPorPagar[]>();
    for (const x of programadas) m.set(x.programada!, [...(m.get(x.programada!) ?? []), x]);
    return [...m];
  }, [programadas]);
  const porCuenta = cuentas.map((c) => {
    const prog = programadas.filter((x) => x.cuentaProgramadaId === c.id).reduce((t, x) => t + x.saldo, 0);
    return { ...c, programado: prog, queda: c.saldo - prog };
  }).filter((c) => c.programado > 0);
  const sinProgramar = facturas.filter((x) => !x.programada && diasEntre(hoy, x.vence) <= 15);

  function abrir(id: string, tipo: Accion["tipo"], x?: FacturaPorPagar) {
    setMsg(null);
    if (accion?.id === id && accion.tipo === tipo) { setAccion(null); return; }
    setAccion({ id, tipo });
    setF({ cuenta: x?.cuentaProgramadaId ?? cuentas[0]?.id ?? "", fecha: tipo === "programar" ? (x?.programada ?? x?.vence ?? hoy) < hoy ? hoy : (x?.programada ?? x?.vence ?? hoy) : hoy, valor: String(x?.saldo ?? ""), referencia: "", vence: x?.vence ?? hoy, motivo: "" });
  }

  async function correr(p: Promise<{ ok: boolean; error?: string }>, ok: string) {
    setOcupado(true);
    const r = await p;
    setOcupado(false);
    if (r.ok) { setAccion(null); setMsg({ ok: true, t: ok }); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  const campo = "rounded border px-2 py-1 text-sm";
  const panel = (x: FacturaPorPagar) => {
    if (!accion || accion.id !== x.id) return null;
    const cuenta = cuentas.find((c) => c.id === f.cuenta);
    return (
      <tr className="bg-ranch-crema/50">
        <td colSpan={7} className="p-3">
          {accion.tipo === "pagar" && (
            cuentas.length ? (
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs">Desde la cuenta<br />
                  <select value={f.cuenta} onChange={(e) => set("cuenta", e.target.value)} className={campo}>{cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre} · {formatearCOP(c.saldo)}</option>)}</select></label>
                <label className="text-xs">Fecha<br /><input type="date" value={f.fecha} max={hoy} min={cuenta?.fechaInicial} onChange={(e) => set("fecha", e.target.value)} className={campo} /></label>
                <label className="text-xs">Valor (saldo {formatearCOP(x.saldo)})<br /><input value={f.valor ? formatearMiles(parseCOP(f.valor)) : ""} onChange={(e) => set("valor", e.target.value)} inputMode="numeric" className={`${campo} w-32 text-right`} /></label>
                <label className="text-xs">Referencia / comprobante<br /><input value={f.referencia} onChange={(e) => set("referencia", e.target.value)} className={campo} /></label>
                <button disabled={ocupado} onClick={() => correr(pagarFactura({ gastoId: x.id, cuentaId: f.cuenta, fecha: f.fecha, valor: parseCOP(f.valor), referencia: f.referencia }), parseCOP(f.valor) < x.saldo ? "Abono registrado." : "Factura pagada.")} className="rounded-lg bg-ranch-verde px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
                  {parseCOP(f.valor) < x.saldo ? "Registrar abono" : "Pagar todo"}
                </button>
                {cuenta && parseCOP(f.valor) > cuenta.saldo && <span className="text-xs text-red-700">⚠ La cuenta tiene {formatearCOP(cuenta.saldo)}</span>}
              </div>
            ) : <p className="text-sm">Primero crea las cuentas en <Link href="/admin/tesoreria" className="underline">Tesorería</Link>.</p>
          )}
          {accion.tipo === "programar" && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs">Pagar el día<br /><input type="date" value={f.fecha} min={hoy} onChange={(e) => set("fecha", e.target.value)} className={campo} /></label>
              <label className="text-xs">Desde la cuenta<br />
                <select value={f.cuenta} onChange={(e) => set("cuenta", e.target.value)} className={campo}>{cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
              <button disabled={ocupado} onClick={() => correr(programarPago(x.id, f.fecha, f.cuenta), "Pago programado.")} className="rounded-lg bg-ranch-dorado px-4 py-1.5 text-sm font-semibold text-ranch-marron-oscuro disabled:opacity-40">Programar</button>
              {x.programada && <button disabled={ocupado} onClick={() => correr(programarPago(x.id, null, null), "Se quitó de la programación.")} className="rounded-lg border px-3 py-1.5 text-sm">Quitar programación</button>}
            </div>
          )}
          {accion.tipo === "vence" && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs">Nueva fecha de vencimiento<br /><input type="date" value={f.vence} min={x.fecha} onChange={(e) => set("vence", e.target.value)} className={campo} /></label>
              <button disabled={ocupado} onClick={() => correr(cambiarVencimiento(x.id, f.vence), "Vencimiento actualizado.")} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema disabled:opacity-40">Guardar</button>
            </div>
          )}
          {accion.tipo === "historial" && (
            <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
              <tbody>
                {x.pagos.map((p) => (
                  <tr key={p.id} className={p.anulado ? "text-ranch-marron/40 line-through" : ""}>
                    <td className="py-0.5">{fechaAMD(p.fecha)}</td><td>{p.cuenta}</td><td>{p.referencia ?? ""}</td><td className="text-right">{formatearCOP(p.valor)}</td>
                    <td className="text-right no-underline">
                      {!p.anulado && (
                        <span className="inline-flex gap-1">
                          <input placeholder="Motivo para anular" value={f.motivo} onChange={(e) => set("motivo", e.target.value)} className="w-36 rounded border px-1 py-0.5" />
                          <button disabled={ocupado} onClick={() => correr(anularPago(p.id, f.motivo), "Pago anulado: la factura vuelve a quedar por pagar.")} className="rounded bg-red-600 px-2 py-0.5 font-semibold text-white">Anular</button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </td>
      </tr>
    );
  };

  const fila = (x: FacturaPorPagar, conPrograma = true) => (
    <Fragment key={x.id}>
      <tr className="border-t border-ranch-marron/10 align-top">
        <td className="py-0.5">
          <b>{x.proveedor}</b>
          <span className="ml-2 text-xs text-ranch-marron/60">{x.numero ? `Factura ${x.numero} · ` : ""}{x.descripcion}</span>
        </td>
        <td className="whitespace-nowrap text-xs">{fechaAMD(x.fecha)}</td>
        <td className={`whitespace-nowrap text-xs font-semibold ${x.tramo === "vencida" ? "text-red-700" : x.tramo === "hoy" ? "text-amber-700" : "text-ranch-marron/70"}`}>
          {fechaAMD(x.vence)}<span className="ml-2 font-normal">{venceTexto(x.vence, hoy)}</span>
        </td>
        <td className="whitespace-nowrap text-right text-xs">{formatearCOP(x.total)}{x.pagado > 0 && <span className="ml-2 text-ranch-verde">abonado {formatearCOP(x.pagado)}</span>}</td>
        <td className="whitespace-nowrap text-right font-bold">{formatearCOP(x.saldo)}</td>
        <td className="whitespace-nowrap text-xs">{conPrograma && (x.programada ? <span className="rounded bg-ranch-dorado/20 px-1.5 py-0.5">📅 {x.programada} · {x.cuentaProgramada}</span> : <span className="text-ranch-marron/40">—</span>)}</td>
        <td className="whitespace-nowrap text-right">
          <button onClick={() => abrir(x.id, "pagar", x)} className="mr-1 rounded bg-ranch-verde px-2 py-0.5 text-xs font-semibold text-white">Pagar</button>
          <button onClick={() => abrir(x.id, "programar", x)} className="mr-1 rounded border px-2 py-0.5 text-xs">📅</button>
          <button onClick={() => abrir(x.id, "vence", x)} title="Cambiar vencimiento" className="mr-1 rounded border px-2 py-0.5 text-xs">⏰</button>
          {x.pagos.length > 0 && <button onClick={() => abrir(x.id, "historial", x)} title="Pagos" className="rounded border px-2 py-0.5 text-xs">🧾 {x.pagos.filter((p) => !p.anulado).length}</button>}
        </td>
      </tr>
      {panel(x)}
    </Fragment>
  );

  const cabeza = (
    <thead><tr className="text-left text-xs uppercase text-ranch-marron/50">
      <th className="py-1">Proveedor y factura</th><th>Fecha</th><th>Vence</th><th className="text-right">Total</th><th className="text-right">Saldo</th><th>Programado</th><th></th>
    </tr></thead>
  );

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">{vista === "todas" ? "Cuentas por pagar" : "Programación de pagos"}</h1>
        <span className="flex gap-3 text-sm">
          {vista === "todas" ? <Link href="/admin/cxp/programacion" className="text-ranch-marron underline">Programación de pagos →</Link> : <Link href="/admin/cxp" className="text-ranch-marron underline">← Cuentas por pagar</Link>}
          <Link href="/admin/gastos" className="text-ranch-marron underline">+ Registrar factura</Link>
        </span>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">
        {vista === "todas"
          ? <>Debemos <b>{formatearCOP(total)}</b> en {facturas.length} factura(s). Cada pago o abono sale de una cuenta de Tesorería.</>
          : <>Qué se paga cada día y desde qué cuenta. Si la cuenta no alcanza, la app avisa.</>}
      </p>

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {TRAMOS.map((t) => (
          <button key={t.id} onClick={() => vista === "todas" ? setFiltro(filtro === t.id ? null : t.id) : router.push(`/admin/cxp?tramo=${t.id}`)}
            className={`rounded-xl border-2 p-2 text-left ${t.clase} ${filtro === t.id ? "ring-2 ring-ranch-marron" : ""}`}>
            <p className="text-xs font-semibold uppercase">{t.label}</p>
            <p className="text-lg font-black">{formatearCOP(resumen[t.id].total)}</p>
            <p className="text-xs">{resumen[t.id].n} factura(s)</p>
          </button>
        ))}
      </div>
      {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      {vista === "todas" ? (
        <div className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
          <div className="mb-2 flex items-center gap-2">
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar proveedor o factura…" className="w-64 rounded border px-2 py-1 text-sm sin-mayusculas" />
            {filtro && <button onClick={() => setFiltro(null)} className="text-xs underline">Ver todas</button>}
            <span className="ml-auto text-sm">Mostrando <b>{formatearCOP(visibles.reduce((t, x) => t + x.saldo, 0))}</b></span>
          </div>
          <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
            {cabeza}
            <tbody>
              {visibles.map((x) => fila(x))}
              {!visibles.length && <tr><td colSpan={7} className="py-3 text-ranch-marron/40 normal-case">No hay facturas por pagar{filtro ? " en este tramo" : ""}.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-4">
          {porCuenta.length > 0 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {porCuenta.map((c) => (
                <div key={c.id} className={`rounded-xl border-2 p-3 ${c.queda < 0 ? "border-red-300 bg-red-50" : "border-ranch-marron/15 bg-white"}`}>
                  <p className="font-bold text-ranch-marron">{c.nombre}</p>
                  <p className="text-xs">Saldo {formatearCOP(c.saldo)} · programado {formatearCOP(c.programado)}</p>
                  <p className={`font-black ${c.queda < 0 ? "text-red-700" : "text-ranch-verde"}`}>{c.queda < 0 ? `Faltan ${formatearCOP(-c.queda)}` : `Queda ${formatearCOP(c.queda)}`}</p>
                </div>
              ))}
            </div>
          )}
          {porFecha.map(([fecha, xs]) => (
            <section key={fecha} className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
              <h2 className={`mb-1 font-bold ${fecha < hoy ? "text-red-700" : "text-ranch-marron"}`}>
                📅 {fechaAMD(fecha)} {fecha < hoy ? "· atrasado" : fecha === hoy ? "· hoy" : ""} <span className="float-right">{formatearCOP(xs.reduce((t, x) => t + x.saldo, 0))}</span>
              </h2>
              <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">{cabeza}<tbody>{xs.map((x) => fila(x))}</tbody></table>
            </section>
          ))}
          {!porFecha.length && <p className="rounded-xl border-2 border-ranch-marron/15 bg-white p-3 text-sm text-ranch-marron/50">No hay pagos programados.</p>}
          <section className="overflow-x-auto rounded-2xl border-2 border-amber-200 bg-amber-50/40 p-3">
            <h2 className="mb-1 font-bold text-ranch-marron">Sin programar que vencen en los próximos 15 días (o ya vencidas)</h2>
            <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">{cabeza}<tbody>
              {sinProgramar.map((x) => fila(x, false))}
              {!sinProgramar.length && <tr><td colSpan={7} className="py-2 text-ranch-marron/40 normal-case">Nada pendiente de programar.</td></tr>}
            </tbody></table>
          </section>
        </div>
      )}
    </main>
  );
}
