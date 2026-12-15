"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { guardarGastosRapidos, anularGastoRapido } from "./actions";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";

interface Fila { fecha: string; tercero: string; rubro: string; descripcion: string; valor: string; areaId: string }
interface Cuenta { id: string; nombre: string; tipo: string; fechaInicial: string }
interface DelDia { id: string; descripcion: string; rubro: string; tercero: string | null; valor: number; estado: string; cuenta: string | null }

const nueva = (fecha: string): Fila => ({ fecha, tercero: "", rubro: "", descripcion: "", valor: "", areaId: "" });

export default function RapidoClient({ hoy, fecha, rubros, proveedores, sugeridos, areas, cuentas, delDia }: {
  hoy: string; fecha: string; rubros: { id: string; ruta: string }[]; proveedores: string[]; sugeridos: Record<string, string>;
  areas: { id: string; nombre: string }[]; cuentas: Cuenta[]; delDia: DelDia[];
}) {
  const router = useRouter();
  const preferida = cuentas.find((c) => c.tipo === "caja_menor") ?? cuentas.find((c) => c.tipo === "caja_general") ?? cuentas[0];
  const [cuenta, setCuenta] = useState(preferida?.id ?? "");
  const [filas, setFilas] = useState<Fila[]>(() => Array.from({ length: 6 }, () => nueva(fecha)));
  const [errores, setErrores] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [anulando, setAnulando] = useState<{ id: string; motivo: string } | null>(null);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  const rutaId = new Map(rubros.map((r) => [r.ruta, r.id]));
  const idRuta = new Map(rubros.map((r) => [r.id, r.ruta]));
  const total = filas.reduce((t, f) => t + parseCOP(f.valor), 0);
  const conDatos = filas.filter((f) => f.tercero || f.descripcion || f.valor || f.rubro).length;

  function cambiar(i: number, k: keyof Fila, v: string) {
    setFilas((p) => {
      const n = p.map((f, j) => (j === i ? { ...f, [k]: v } : f));
      // Al escoger un tercero conocido, se sugiere el rubro que más se le ha usado.
      if (k === "tercero" && !n[i].rubro) {
        const id = sugeridos[v.trim().toUpperCase()];
        if (id && idRuta.has(id)) n[i] = { ...n[i], rubro: idRuta.get(id)! };
      }
      // Siempre queda una fila libre al final.
      if (i === n.length - 1 && v) n.push(nueva(n[i].fecha));
      return n;
    });
    if (errores[i + 1]) setErrores((e) => { const c = { ...e }; delete c[i + 1]; return c; });
  }

  async function guardar() {
    setMsg(null);
    setErrores({});
    const malRubro = filas.map((f, i) => (f.rubro && !rutaId.has(f.rubro) ? i + 1 : 0)).filter(Boolean);
    if (malRubro.length) { setErrores(Object.fromEntries(malRubro.map((n) => [n, "escoge el rubro de la lista"]))); setMsg({ ok: false, t: "Hay rubros que no están en la lista." }); return; }
    setOcupado(true);
    const r = await guardarGastosRapidos(cuenta || null, filas.map((f) => ({ fecha: f.fecha, tercero: f.tercero, rubroId: rutaId.get(f.rubro) ?? "", descripcion: f.descripcion, valor: parseCOP(f.valor), areaId: f.areaId || null })));
    setOcupado(false);
    if (r.ok) {
      setMsg({ ok: true, t: `Guardados ${r.n} gasto(s) por ${formatearCOP(r.total ?? 0)}.` });
      setFilas(Array.from({ length: 6 }, () => nueva(fecha)));
      router.refresh();
      refs.current[0]?.focus();
    } else {
      setMsg({ ok: false, t: r.error ?? "Error" });
      if (r.errores) setErrores(Object.fromEntries(r.errores.map((e) => [e.fila, e.error])));
    }
  }

  async function anular() {
    if (!anulando) return;
    const r = await anularGastoRapido(anulando.id, anulando.motivo);
    if (r.ok) { setAnulando(null); setMsg({ ok: true, t: "Gasto anulado." }); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }

  const c = "w-full rounded border border-ranch-marron/20 px-1.5 py-1 text-sm";
  const totalDia = delDia.filter((g) => g.estado !== "anulado").reduce((t, g) => t + g.valor, 0);
  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Gasto rápido de contado</h1>
        <Link href="/admin/gastos" className="text-sm text-ranch-marron underline">Factura con IVA o a crédito →</Link>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">Para lo que se paga en efectivo al momento: gasolina, refrigerios, aseo, jornales, repuestos menores. Escribe fila por fila como en el Excel; al escoger un tercero conocido la app propone su rubro.</p>

      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label className="text-sm">Fecha<br /><input type="date" value={fecha} max={hoy} onChange={(e) => router.push(`?fecha=${e.target.value}`)} className="rounded border px-2 py-1" /></label>
        {cuentas.length ? (
          <label className="text-sm">Sale de la cuenta<br />
            <select value={cuenta} onChange={(e) => setCuenta(e.target.value)} className="rounded border px-2 py-1">{cuentas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select>
          </label>
        ) : <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">Sin cuentas en Tesorería: los gastos quedan pagados pero no restan de ninguna caja. <Link href="/admin/tesoreria" className="underline">Crear cuentas</Link></p>}
        <span className="ml-auto text-sm">{conDatos} fila(s) · <b className="text-lg text-ranch-marron">{formatearCOP(total)}</b></span>
        <button onClick={guardar} disabled={ocupado || !conDatos} className="rounded-lg bg-ranch-marron px-5 py-2 font-semibold text-ranch-crema disabled:opacity-40">{ocupado ? "Guardando…" : "Guardar planilla"}</button>
      </div>
      {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      <datalist id="rapido-terceros">{proveedores.map((p) => <option key={p} value={p} />)}</datalist>
      <datalist id="rapido-rubros">{rubros.map((r) => <option key={r.id} value={r.ruta} />)}</datalist>

      <div className="mb-6 overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50">
            <th className="w-6">#</th><th className="w-36">Fecha</th><th>Tercero (a quién)</th><th>Rubro</th><th>Qué se pagó</th><th className="w-32 text-right">Valor</th><th className="w-36">Área</th>
          </tr></thead>
          <tbody>
            {filas.map((f, i) => (
              <tr key={i} className={errores[i + 1] ? "bg-red-50" : ""}>
                <td className="text-xs text-ranch-marron/40">{i + 1}</td>
                <td className="py-0.5 pr-1"><input type="date" value={f.fecha} max={hoy} onChange={(e) => cambiar(i, "fecha", e.target.value)} className={c} /></td>
                <td className="pr-1"><input ref={(el) => { refs.current[i] = el; }} list="rapido-terceros" value={f.tercero} onChange={(e) => cambiar(i, "tercero", e.target.value)} className={c} /></td>
                <td className="pr-1"><input list="rapido-rubros" value={f.rubro} onChange={(e) => cambiar(i, "rubro", e.target.value)} placeholder="Escribe para buscar" className={`${c} ${f.rubro && !rutaId.has(f.rubro) ? "border-red-400" : ""}`} /></td>
                <td className="pr-1"><input value={f.descripcion} onChange={(e) => cambiar(i, "descripcion", e.target.value)} className={c} /></td>
                <td className="pr-1"><input value={f.valor ? formatearMiles(parseCOP(f.valor)) : ""} onChange={(e) => cambiar(i, "valor", e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") refs.current[i + 1]?.focus(); }} inputMode="numeric" className={`${c} text-right`} /></td>
                <td><select value={f.areaId} onChange={(e) => cambiar(i, "areaId", e.target.value)} className={c}><option value="">—</option>{areas.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}</select></td>
              </tr>
            ))}
          </tbody>
        </table>
        {Object.keys(errores).length > 0 && <ul className="mt-2 text-xs text-red-700">{Object.entries(errores).map(([n, e]) => <li key={n}>Fila {n}: {e}</li>)}</ul>}
        <p className="mt-2 text-xs text-ranch-marron/50">Enter en el valor pasa a la siguiente fila. Las filas vacías no se guardan. Si el tercero no está en la lista, su nombre queda en la descripción.</p>
      </div>

      <section className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
        <h2 className="mb-2 font-bold text-ranch-marron">Gastos rápidos del {fechaAMD(fecha)} · {formatearCOP(totalDia)}</h2>
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <tbody>
            {delDia.map((g) => (
              <tr key={g.id} className={`border-t border-ranch-marron/10 ${g.estado === "anulado" ? "text-ranch-marron/40 line-through" : ""}`}>
                <td className="py-0.5">{g.descripcion}<span className="ml-2 text-xs text-ranch-marron/50">{g.rubro}{g.tercero ? ` · ${g.tercero}` : ""}{g.cuenta ? ` · de ${g.cuenta}` : ""}</span></td>
                <td className="text-right font-semibold">{formatearCOP(g.valor)}</td>
                <td className="w-48 text-right">
                  {g.estado !== "anulado" && (anulando?.id === g.id ? (
                    <span className="flex justify-end gap-1 no-underline">
                      <input autoFocus value={anulando.motivo} onChange={(e) => setAnulando({ id: g.id, motivo: e.target.value })} placeholder="Motivo" className="w-24 rounded border px-1 py-0.5 text-xs" />
                      <button onClick={anular} className="rounded bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">Anular</button>
                      <button onClick={() => setAnulando(null)} className="rounded border px-2 py-0.5 text-xs">✕</button>
                    </span>
                  ) : <button onClick={() => setAnulando({ id: g.id, motivo: "" })} className="rounded border border-red-300 px-2 py-0.5 text-xs text-red-600">Anular</button>)}
                </td>
              </tr>
            ))}
            {!delDia.length && <tr><td className="py-0.5 text-ranch-marron/40 normal-case">Ninguno todavía.</td></tr>}
          </tbody>
        </table>
      </section>
    </main>
  );
}
