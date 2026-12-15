"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { crearGasto, type EntradaGasto } from "./actions";
import { totalGasto } from "@/lib/gastos/calculo";
import { calcularRetencion, tarifaTexto, vencimientoSegun, diasCredito } from "@/lib/cxp/cxp";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import CargarFactura from "@/components/CargarFactura";
import type { ResultadoLectura } from "@/lib/facturas/leer-bd";
import { fechaAMD } from "@/lib/tiempo";
import { formatearNumero } from "@/lib/dinero/numero";

interface GastoFila {
  id: string; fecha: string; rubro: string; proveedor: string; descripcion: string; total: number; estado: string;
  area: string | null; solicitante: string | null;
}
interface Proveedor { nombre: string; nit: string | null; condicion: string | null; conceptoId: string | null }
interface Concepto { id: string; tipo: "retefuente" | "reteica"; nombre: string; tarifaPbs: number; baseMinimaUvt: number }

export default function GastosClient({
  fechaHoy, rubros, medios, gastos, areas, empleados, proveedores, conceptos, uvt, cuentas,
}: {
  fechaHoy: string; rubros: { id: string; path: string }[]; medios: { id: string; nombre: string }[]; gastos: GastoFila[];
  areas: { id: string; nombre: string }[]; empleados: { id: string; nombre: string; area_id: string | null }[];
  proveedores: Proveedor[]; conceptos: Concepto[]; uvt: number; cuentas: { id: string; nombre: string }[];
}) {
  const router = useRouter();
  const inicial = {
    rubro_gasto_id: "", proveedor_nombre: "", proveedor_nit: "", descripcion: "", fecha_gasto: fechaHoy, numero: "",
    base: "", iva: "", retefuente: "", reteica: "", otras: "", medio_pago_id: "", cuenta_id: "", estado: "pendiente" as "pendiente" | "pagado", soporte: "",
    area_id: "", solicitante_id: "", concepto_rf: "", concepto_ica: "", vence: "",
  };
  const [f, setF] = useState(inicial);
  // Si la persona escribe la retención o el vencimiento a mano, la app deja de calcularlos.
  const [manual, setManual] = useState({ rf: false, ica: false, vence: false });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  const rfConceptos = conceptos.filter((c) => c.tipo === "retefuente");
  const icaConceptos = conceptos.filter((c) => c.tipo === "reteica");
  const proveedor = proveedores.find((p) => p.nombre === f.proveedor_nombre.trim().toUpperCase());
  const base = parseCOP(f.base);
  const rfCalc = calcularRetencion(base, rfConceptos.find((c) => c.id === f.concepto_rf), uvt);
  const icaCalc = calcularRetencion(base, icaConceptos.find((c) => c.id === f.concepto_ica), uvt);
  const rf = manual.rf ? parseCOP(f.retefuente) : rfCalc;
  const ica = manual.ica ? parseCOP(f.reteica) : icaCalc;
  const vence = manual.vence ? f.vence : vencimientoSegun(f.fecha_gasto, proveedor?.condicion);
  const total = useMemo(
    () => totalGasto({ base_gravable: base, iva: parseCOP(f.iva), retefuente: rf, reteica: ica, otras_retenciones: parseCOP(f.otras) }),
    [base, f.iva, rf, ica, f.otras],
  );
  const conceptoRf = rfConceptos.find((c) => c.id === f.concepto_rf);
  const bajoBase = conceptoRf && base > 0 && rfCalc === 0 && conceptoRf.tarifaPbs > 0;

  function escogerProveedor(nombre: string) {
    const p = proveedores.find((x) => x.nombre === nombre.trim().toUpperCase());
    setF((prev) => ({ ...prev, proveedor_nombre: nombre, proveedor_nit: p?.nit ?? prev.proveedor_nit, concepto_rf: p?.conceptoId ?? prev.concepto_rf }));
  }

  // Factura cargada (ZIP/XML o foto): llena el formulario; queda como soporte.
  const [cargaKey, setCargaKey] = useState(0);
  function aplicarFactura(r: ResultadoLectura) {
    const fa = r.factura;
    const nombre = r.proveedor?.nombre ?? fa.proveedor.nombre.toUpperCase();
    const p = proveedores.find((x) => x.nombre === nombre);
    const descripcion = fa.lineas.map((l) => l.descripcion).join(", ");
    setF((prev) => ({
      ...prev,
      proveedor_nombre: nombre,
      proveedor_nit: fa.proveedor.nit ?? p?.nit ?? prev.proveedor_nit,
      concepto_rf: p?.conceptoId ?? prev.concepto_rf,
      numero: fa.numero ?? prev.numero,
      fecha_gasto: fa.fecha ?? prev.fecha_gasto,
      rubro_gasto_id: r.rubroId ?? prev.rubro_gasto_id,
      descripcion: descripcion.length > 250 ? descripcion.slice(0, 247) + "…" : descripcion,
      base: String(fa.subtotal || Math.max(0, fa.total - fa.iva)),
      iva: String(fa.iva),
      vence: fa.vence ?? prev.vence,
      soporte: `/admin/facturas/archivo/${r.archivoId}`,
    }));
    setManual((m) => ({ ...m, vence: !!fa.vence }));
  }

  async function guardar() {
    setMsg(null);
    setEnviando(true);
    const entrada: EntradaGasto = {
      rubro_gasto_id: f.rubro_gasto_id, proveedor_nombre: f.proveedor_nombre, proveedor_nit: f.proveedor_nit,
      descripcion: f.descripcion, fecha_gasto: f.fecha_gasto, numero_factura: f.numero,
      base_gravable: base, iva: parseCOP(f.iva), retefuente: rf, reteica: ica, otras_retenciones: parseCOP(f.otras),
      concepto_retefuente_id: f.concepto_rf || null, concepto_reteica_id: f.concepto_ica || null,
      fecha_vencimiento: f.estado === "pendiente" ? vence : undefined,
      medio_pago_id: f.medio_pago_id || null, cuenta_pago_id: f.estado === "pagado" ? f.cuenta_id || null : null,
      estado: f.estado, soporte_archivo: f.soporte, area_id: f.area_id || null, solicitante_id: f.solicitante_id || null,
    };
    if (f.estado === "pagado" && cuentas.length && !f.cuenta_id) {
      setEnviando(false);
      setMsg({ ok: false, t: "Escoge la cuenta de la que salió el pago." });
      return;
    }
    const r = await crearGasto(entrada);
    setEnviando(false);
    if (r.ok) {
      setMsg({ ok: true, t: f.estado === "pagado" ? "Factura registrada y pagada." : `Factura registrada: vence el ${fechaAMD(vence)}.` });
      setF((p) => ({ ...inicial, fecha_gasto: p.fecha_gasto, estado: p.estado, cuenta_id: p.cuenta_id }));
      setManual({ rf: false, ica: false, vence: false });
      setCargaKey((k) => k + 1);
      router.refresh();
    } else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  const campo = "w-full rounded border px-2 py-1";
  const money = ({ k, campo: c, valor, onChange, nota }: { k: string; campo: string; valor: number | string; onChange: (v: string) => void; nota?: string }) => (
    <label key={c} className="text-sm">
      <span className="block text-ranch-marron/70">{k}</span>
      <input value={valor ? formatearMiles(typeof valor === "number" ? valor : parseCOP(valor)) : ""} onChange={(e) => onChange(e.target.value)} inputMode="numeric" placeholder="0" className={`${campo} text-right`} name={c} />
      {nota && <span className="block text-xs text-ranch-marron/50">{nota}</span>}
    </label>
  );

  return (
    <main className="mx-auto max-w-5xl p-4">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-black text-ranch-marron">Registrar egresos</h1>
        <Link href="/admin/cxp" className="text-sm text-ranch-marron underline">Cuentas por pagar →</Link>
      </div>

      <section className="mb-6 rounded-xl border-2 border-ranch-marron/20 bg-white p-4">
        <h2 className="mb-3 font-bold text-ranch-marron">Factura o gasto</h2>
        <CargarFactura key={cargaKey} onLeida={aplicarFactura} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-sm sm:col-span-2"><span className="block text-ranch-marron/70">Proveedor</span>
            <input list="proveedores-gasto" value={f.proveedor_nombre} onChange={(e) => escogerProveedor(e.target.value)} placeholder="Nombre" className={campo} />
            <datalist id="proveedores-gasto">{proveedores.map((p) => <option key={p.nombre} value={p.nombre} />)}</datalist>
            {proveedor && <span className="block text-xs text-ranch-marron/50">{diasCredito(proveedor.condicion) ? `Crédito ${diasCredito(proveedor.condicion)} días` : "De contado"}</span>}
          </label>
          <label className="text-sm"><span className="block text-ranch-marron/70">NIT / Cédula</span>
            <input value={f.proveedor_nit} onChange={(e) => set("proveedor_nit", e.target.value)} className={campo} /></label>
          <label className="text-sm"><span className="block text-ranch-marron/70">N.° de factura</span>
            <input value={f.numero} onChange={(e) => set("numero", e.target.value)} placeholder="FE-1234" className={campo} /></label>
          <label className="text-sm"><span className="block text-ranch-marron/70">Fecha de la factura</span>
            <input type="date" value={f.fecha_gasto} onChange={(e) => set("fecha_gasto", e.target.value)} className={campo} /></label>
          <label className="text-sm"><span className="block text-ranch-marron/70">Rubro</span>
            <select value={f.rubro_gasto_id} onChange={(e) => set("rubro_gasto_id", e.target.value)} className={campo}>
              <option value="">Selecciona…</option>
              {rubros.map((r) => <option key={r.id} value={r.id}>{r.path}</option>)}
            </select></label>
          <label className="text-sm sm:col-span-3"><span className="block text-ranch-marron/70">Descripción</span>
            <input value={f.descripcion} onChange={(e) => set("descripcion", e.target.value)} className={campo} /></label>
          <label className="text-sm"><span className="block text-ranch-marron/70">¿Quién lo pidió?</span>
            <select value={f.solicitante_id} onChange={(e) => { const emp = empleados.find((x) => x.id === e.target.value); setF((p) => ({ ...p, solicitante_id: e.target.value, area_id: emp?.area_id ?? p.area_id })); }} className={campo}>
              <option value="">Selecciona…</option>
              {empleados.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select></label>
          <label className="text-sm"><span className="block text-ranch-marron/70">¿Dónde se consume? (área)</span>
            <select value={f.area_id} onChange={(e) => set("area_id", e.target.value)} className={campo}>
              <option value="">Selecciona…</option>
              {areas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select></label>
          <label className="text-sm"><span className="block text-ranch-marron/70">Soporte (URL de la factura){f.soporte.startsWith("/") && <a href={f.soporte} target="_blank" rel="noreferrer" className="ml-1 underline">ver</a>}</span>
            <input value={f.soporte} onChange={(e) => set("soporte", e.target.value)} placeholder="https://…" className={campo} /></label>
        </div>

        <h3 className="mb-2 mt-4 text-sm font-bold uppercase text-ranch-marron/60">Valores y retenciones</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {money({ k: "Base (antes de IVA)", campo: "base", valor: f.base, onChange: (v) => set("base", v) })}
          {money({ k: "IVA", campo: "iva", valor: f.iva, onChange: (v) => set("iva", v) })}
          {money({ k: "Otras retenciones", campo: "otras", valor: f.otras, onChange: (v) => set("otras", v) })}
          <label className="text-sm"><span className="block text-ranch-marron/70">Concepto de retención en la fuente</span>
            <select value={f.concepto_rf} onChange={(e) => { set("concepto_rf", e.target.value); setManual((m) => ({ ...m, rf: false })); }} className={campo}>
              <option value="">Sin retención</option>
              {rfConceptos.map((c) => <option key={c.id} value={c.id}>{c.nombre} · {tarifaTexto(c.tarifaPbs)}{c.baseMinimaUvt ? ` desde ${c.baseMinimaUvt} UVT` : ""}</option>)}
            </select></label>
          {money({
            k: "Retefuente", campo: "retefuente", valor: rf, onChange: (v) => { set("retefuente", v); setManual((m) => ({ ...m, rf: true })); },
            nota: manual.rf ? "Escrita a mano" : bajoBase ? `No llega a la base (${formatearCOP(conceptoRf!.baseMinimaUvt * uvt)})` : f.concepto_rf ? "Calculada por la app" : undefined,
          })}
          <span />
          <label className="text-sm"><span className="block text-ranch-marron/70">ReteICA</span>
            <select value={f.concepto_ica} onChange={(e) => { set("concepto_ica", e.target.value); setManual((m) => ({ ...m, ica: false })); }} className={campo}>
              <option value="">Sin reteICA</option>
              {icaConceptos.map((c) => <option key={c.id} value={c.id}>{c.nombre} · {formatearNumero((c.tarifaPbs / 10), { max: 3 })} x mil</option>)}
            </select></label>
          {money({ k: "Valor reteICA", campo: "reteica", valor: ica, onChange: (v) => { set("reteica", v); setManual((m) => ({ ...m, ica: true })); }, nota: manual.ica ? "Escrita a mano" : undefined })}
        </div>

        <h3 className="mb-2 mt-4 text-sm font-bold uppercase text-ranch-marron/60">Pago</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-sm"><span className="block text-ranch-marron/70">Estado</span>
            <select value={f.estado} onChange={(e) => set("estado", e.target.value)} className={campo}>
              <option value="pendiente">Por pagar (crédito)</option>
              <option value="pagado">Ya se pagó (contado)</option>
            </select></label>
          {f.estado === "pendiente" ? (
            <label className="text-sm"><span className="block text-ranch-marron/70">Vence</span>
              <input type="date" value={vence} min={f.fecha_gasto} onChange={(e) => { set("vence", e.target.value); setManual((m) => ({ ...m, vence: true })); }} className={campo} />
              <span className="block text-xs text-ranch-marron/50">{manual.vence ? "Escrita a mano" : "Según las condiciones del proveedor"}</span>
            </label>
          ) : cuentas.length ? (
            <label className="text-sm"><span className="block text-ranch-marron/70">Pagado desde la cuenta</span>
              <select value={f.cuenta_id} onChange={(e) => set("cuenta_id", e.target.value)} className={campo}>
                <option value="">Selecciona…</option>
                {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select></label>
          ) : (
            <label className="text-sm"><span className="block text-ranch-marron/70">Medio de pago</span>
              <select value={f.medio_pago_id} onChange={(e) => set("medio_pago_id", e.target.value)} className={campo}>
                <option value="">Selecciona…</option>
                {medios.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
              </select></label>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-ranch-marron/10 pt-3">
          <span className="text-sm text-ranch-marron/70">
            Base {formatearCOP(base)} + IVA {formatearCOP(parseCOP(f.iva))} − retenciones {formatearCOP(rf + ica + parseCOP(f.otras))} ={" "}
            <strong className="text-lg text-ranch-marron">{formatearCOP(total)}</strong> a pagar
          </span>
          <button onClick={guardar} disabled={enviando} className="rounded-lg bg-ranch-marron px-5 py-2 font-semibold text-ranch-crema disabled:opacity-50">
            {enviando ? "Guardando…" : "Registrar"}
          </button>
        </div>
        {msg && <p className={`mt-2 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}
      </section>

      <section className="rounded-xl border-2 border-ranch-marron/20 bg-white p-4">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-bold text-ranch-marron">Últimos registros</h2>
          <Link href="/admin/cxp" className="text-sm text-ranch-marron underline">Pagar y abonar en Cuentas por pagar →</Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
            <thead><tr className="text-left text-[11px] text-ranch-marron/60">
              <th className="whitespace-nowrap py-1 pr-3">Fecha</th><th className="pr-3">Rubro</th><th className="pr-3">Proveedor</th><th className="pr-3">Área</th><th className="pr-3">Pidió</th><th className="whitespace-nowrap pr-3 text-right">Total</th><th className="whitespace-nowrap">Estado</th>
            </tr></thead>
            <tbody>
              {gastos.map((g) => (
                <tr key={g.id} className="border-t border-ranch-marron/10 align-top">
                  <td className="whitespace-nowrap py-0.5 pr-3 tabular-nums">{fechaAMD(g.fecha)}</td>
                  <td className="py-0.5 pr-3">{g.rubro}</td>
                  <td className="py-0.5 pr-3">{g.proveedor}</td>
                  <td className="py-0.5 pr-3 text-ranch-marron/70">{g.area ?? "—"}</td>
                  <td className="py-0.5 pr-3 text-ranch-marron/70">{g.solicitante ?? "—"}</td>
                  <td className="whitespace-nowrap py-0.5 pr-3 text-right tabular-nums">{formatearCOP(g.total)}</td>
                  <td className="whitespace-nowrap py-0.5"><span className={g.estado === "pagado" ? "text-ranch-verde" : g.estado === "anulado" ? "text-red-600" : "text-ranch-dorado"}>{g.estado === "pendiente" ? "por pagar" : g.estado}</span></td>
                </tr>
              ))}
              {gastos.length === 0 && <tr><td colSpan={7} className="py-2 text-ranch-marron/40">Sin registros aún.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
