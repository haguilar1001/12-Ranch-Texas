"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { guardarTrabajador } from "../actions";
import { BANCOS } from "@/lib/extras/extras";

interface Persona {
  id: string; nombre: string; tipoDocumento: string | null; documento: string | null; telefono: string | null; municipio: string | null; direccion: string | null;
  areaId: string | null; area: string | null; cargoExtraId: string | null; cargo: string | null; bancoCodigo: number | null; numeroCuenta: string | null;
  tipoTransaccion: number | null; cuentaTitular: string | null; cuentaTitularDocumento: string | null; observaciones: string | null; activo: boolean;
  jornadas90: number; ultima: string | null;
}

const vacio = { nombre: "", tipoDocumento: "CC", documento: "", telefono: "", municipio: "", direccion: "", areaId: "", cargoExtraId: "", bancoCodigo: "1507", numeroCuenta: "", tipoTransaccion: "37", prestada: false, cuentaTitular: "", cuentaTitularDocumento: "", observaciones: "", activo: true };
const incompleto = (p: Persona) => !p.documento || !p.bancoCodigo || !p.numeroCuenta;

export default function TrabajadoresClient({ ver, personas, areas, cargos }: { ver: string; personas: Persona[]; areas: { id: string; nombre: string }[]; cargos: { id: string; nombre: string }[] }) {
  const router = useRouter();
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<"activos" | "incompletos" | "inactivos" | "todos">(ver === "incompletos" ? "incompletos" : "activos");
  const [editando, setEditando] = useState<string | null>(null);
  const [f, setF] = useState(vacio);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const set = (k: keyof typeof vacio, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));

  const lista = personas.filter((p) =>
    (filtro === "todos" || (filtro === "activos" && p.activo) || (filtro === "inactivos" && !p.activo) || (filtro === "incompletos" && p.activo && incompleto(p))) &&
    (!busca || `${p.nombre} ${p.documento ?? ""} ${p.area ?? ""}`.toLowerCase().includes(busca.toLowerCase())));

  function abrir(p?: Persona) {
    setMsg(null);
    if (!p) { setF(vacio); setEditando("nuevo"); return; }
    setF({
      nombre: p.nombre, tipoDocumento: p.tipoDocumento ?? "CC", documento: p.documento ?? "", telefono: p.telefono ?? "", municipio: p.municipio ?? "", direccion: p.direccion ?? "",
      areaId: p.areaId ?? "", cargoExtraId: p.cargoExtraId ?? "", bancoCodigo: String(p.bancoCodigo ?? ""), numeroCuenta: p.numeroCuenta ?? "", tipoTransaccion: String(p.tipoTransaccion ?? 37),
      prestada: !!p.cuentaTitular, cuentaTitular: p.cuentaTitular ?? "", cuentaTitularDocumento: p.cuentaTitularDocumento ?? "", observaciones: p.observaciones ?? "", activo: p.activo,
    });
    setEditando(p.id);
  }

  async function guardar() {
    const r = await guardarTrabajador(editando === "nuevo" ? null : editando, {
      ...f, bancoCodigo: f.bancoCodigo ? Number(f.bancoCodigo) : null, tipoTransaccion: Number(f.tipoTransaccion) || 37,
      cuentaTitular: f.prestada ? f.cuentaTitular : "", cuentaTitularDocumento: f.prestada ? f.cuentaTitularDocumento : "",
    });
    if (r.ok) { setEditando(null); setMsg({ ok: true, t: "Guardado." }); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  const campo = "w-full rounded border px-2 py-1 text-sm";
  const n = { activos: personas.filter((p) => p.activo).length, incompletos: personas.filter((p) => p.activo && incompleto(p)).length, inactivos: personas.filter((p) => !p.activo).length, todos: personas.length };
  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Trabajadores extra</h1>
        <Link href="/admin/personal/extras" className="text-sm text-ranch-marron underline">← Semana de extras</Link>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">Las personas que se pagan por jornada. Para el archivo de Bancolombia cada una necesita cédula, banco y cuenta (Nequi va como cuenta de ahorros, tipo 37).</p>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(["activos", "incompletos", "inactivos", "todos"] as const).map((k) => (
          <button key={k} onClick={() => setFiltro(k)} className={`rounded-full px-3 py-1 text-sm ${filtro === k ? "bg-ranch-marron text-ranch-crema" : "border border-ranch-marron/25 bg-white"} ${k === "incompletos" && n.incompletos ? "text-amber-800" : ""}`}>
            {k === "incompletos" ? "⚠ Sin datos de pago" : k[0].toUpperCase() + k.slice(1)} ({n[k]})
          </button>
        ))}
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nombre, cédula o área…" className="sin-mayusculas ml-auto w-64 rounded border px-2 py-1 text-sm" />
        <button onClick={() => abrir()} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema">+ Nueva persona</button>
      </div>
      {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      {editando && (
        <section className="mb-4 rounded-2xl border-2 border-ranch-dorado bg-white p-4">
          <h2 className="mb-2 font-bold text-ranch-marron">{editando === "nuevo" ? "Nueva persona" : `Editar ${f.nombre}`}</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <label className="text-xs sm:col-span-2">Nombre completo<input value={f.nombre} onChange={(e) => set("nombre", e.target.value)} className={campo} /></label>
            <label className="text-xs">Tipo de documento<select value={f.tipoDocumento} onChange={(e) => set("tipoDocumento", e.target.value)} className={campo}><option>CC</option><option>TI</option><option>CE</option><option>PPT</option><option>PA</option></select></label>
            <label className="text-xs">Número de documento<input value={f.documento} onChange={(e) => set("documento", e.target.value)} inputMode="numeric" className={campo} /></label>
            <label className="text-xs">Área<select value={f.areaId} onChange={(e) => set("areaId", e.target.value)} className={campo}><option value="">—</option>{areas.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}</select></label>
            <label className="text-xs">Cargo habitual<select value={f.cargoExtraId} onChange={(e) => set("cargoExtraId", e.target.value)} className={campo}><option value="">—</option>{cargos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
            <label className="text-xs">Teléfono<input value={f.telefono} onChange={(e) => set("telefono", e.target.value)} inputMode="tel" className={campo} /></label>
            <label className="text-xs">Municipio<input value={f.municipio} onChange={(e) => set("municipio", e.target.value)} className={campo} /></label>
            <label className="text-xs sm:col-span-2">Dirección<input value={f.direccion} onChange={(e) => set("direccion", e.target.value)} className={campo} /></label>
            <label className="text-xs">Banco<select value={f.bancoCodigo} onChange={(e) => set("bancoCodigo", e.target.value)} className={campo}><option value="">—</option>{Object.entries(BANCOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="text-xs">Número de cuenta / celular Nequi<input value={f.numeroCuenta} onChange={(e) => set("numeroCuenta", e.target.value)} inputMode="numeric" className={campo} /></label>
            <label className="text-xs">Tipo de cuenta<select value={f.tipoTransaccion} onChange={(e) => set("tipoTransaccion", e.target.value)} className={campo}><option value="37">Ahorros / Nequi (37)</option><option value="27">Corriente (27)</option></select></label>
            <label className="flex items-end gap-1 pb-1 text-xs"><input type="checkbox" checked={f.prestada} onChange={(e) => set("prestada", e.target.checked)} />La cuenta es de otra persona</label>
            {f.prestada && <label className="text-xs sm:col-span-2">Titular de la cuenta<input value={f.cuentaTitular} onChange={(e) => set("cuentaTitular", e.target.value)} className={campo} /></label>}
            {f.prestada && <label className="text-xs">Documento del titular<input value={f.cuentaTitularDocumento} onChange={(e) => set("cuentaTitularDocumento", e.target.value)} inputMode="numeric" className={campo} /></label>}
            <label className="text-xs sm:col-span-3">Observaciones<input value={f.observaciones} onChange={(e) => set("observaciones", e.target.value)} className={campo} /></label>
            <label className="flex items-end gap-1 pb-1 text-xs"><input type="checkbox" checked={f.activo} onChange={(e) => set("activo", e.target.checked)} />Activo</label>
          </div>
          {f.prestada && <p className="mt-2 text-xs text-amber-800">Con cuenta prestada, el archivo del banco sale con la cédula de la persona que trabajó; verifica con el banco si debe ir la del titular.</p>}
          <div className="mt-3 flex justify-end gap-2">
            <button onClick={() => setEditando(null)} className="rounded-lg border px-4 py-1.5 text-sm">Cancelar</button>
            <button onClick={guardar} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema">Guardar</button>
          </div>
        </section>
      )}

      <div className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Persona</th><th>Área · cargo</th><th>Pago</th><th className="text-right">Jornadas 90 días</th><th></th></tr></thead>
          <tbody>
            {lista.slice(0, 300).map((p) => (
              <tr key={p.id} className={`border-t border-ranch-marron/10 ${p.activo ? "" : "text-ranch-marron/40"}`}>
                <td className="py-0.5">{p.nombre}<span className="ml-2 text-xs text-ranch-marron/50">{p.tipoDocumento ?? "CC"} {p.documento ?? "sin documento"}{p.telefono ? ` · ${p.telefono}` : ""}</span></td>
                <td className="text-xs">{p.area ?? "—"}<span className="ml-2">{p.cargo ?? "—"}</span></td>
                <td className="text-xs">
                  {p.bancoCodigo && p.numeroCuenta ? <>{BANCOS[p.bancoCodigo] ?? p.bancoCodigo} {p.numeroCuenta}{p.cuentaTitular && <span className="ml-2 text-amber-800">Cuenta de {p.cuentaTitular}</span>}</> : <span className="text-amber-800">⚠ Falta {[!p.bancoCodigo && "banco", !p.numeroCuenta && "cuenta"].filter(Boolean).join(" y ")}</span>}
                </td>
                <td className="text-right text-xs">{p.jornadas90 || "—"}{p.ultima && <span className="ml-2 text-ranch-marron/50">última {p.ultima}</span>}</td>
                <td className="text-right"><button onClick={() => abrir(p)} className="rounded border px-2 py-0.5 text-xs">Editar</button></td>
              </tr>
            ))}
            {lista.length > 300 && <tr><td colSpan={5} className="py-2 text-xs text-ranch-marron/50">Mostrando 300 de {lista.length}: usa el buscador.</td></tr>}
            {!lista.length && <tr><td colSpan={5} className="py-3 text-ranch-marron/40 normal-case">Nadie en esta lista.</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
