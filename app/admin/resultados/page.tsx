import Link from "next/link";
import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { formatearCOP } from "@/lib/dinero/cop";
import { pygCalculado } from "@/lib/pyg/calculado-bd";
import { UNIDADES_PYG, type LineaPyg, type UnidadPyg } from "@/lib/pyg/calculado";

export const dynamic = "force-dynamic";

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const mill = (v: number) => (v === 0 ? "—" : `${v < 0 ? "−" : ""}${(Math.abs(v) / 1e6).toLocaleString("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`);

// Estado de resultados calculado por la app: ventas − egresos registrados, por unidad.
export default async function ResultadosPage({ searchParams }: { searchParams: Promise<{ anio?: string; unidad?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "consulta")) return <main className="p-6">Sin acceso.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const anioHoy = Number(hoy.slice(0, 4));
  const anio = /^\d{4}$/.test(sp.anio ?? "") ? Number(sp.anio) : anioHoy;
  const unidad: UnidadPyg = UNIDADES_PYG.some((u) => u.id === sp.unidad) ? (sp.unidad as UnidadPyg) : "parque";
  const nMeses = anio === anioHoy ? Number(hoy.slice(5, 7)) : 12;
  const d = await pygCalculado(anio, unidad, nMeses);
  const p = d.pyg;
  const meses = Array.from({ length: nMeses }, (_, i) => i);
  const url = (cambio: Record<string, string>) => `?${new URLSearchParams({ anio: String(anio), unidad, ...cambio })}`;
  const tot = (l: LineaPyg) => l.meses.slice(0, nMeses).reduce((a, b) => a + b, 0);

  const Fila = ({ l, clase = "", sub = false }: { l: LineaPyg; clase?: string; sub?: boolean }) => (
    <tr className={`border-b border-ranch-marron/10 ${clase}`}>
      <td className={`sticky left-0 whitespace-nowrap bg-inherit py-0.5 pr-3 ${sub ? "pl-6 text-xs text-ranch-marron/60" : ""}`}>{l.nombre}</td>
      {meses.map((i) => <td key={i} className={`whitespace-nowrap px-2 py-0.5 text-right tabular-nums ${sub ? "text-xs text-ranch-marron/60" : ""} ${l.meses[i] < 0 ? "text-red-700" : ""}`}>{mill(l.meses[i])}</td>)}
      <td className={`whitespace-nowrap px-2 py-0.5 text-right font-semibold tabular-nums ${sub ? "text-xs font-normal text-ranch-marron/60" : ""} ${tot(l) < 0 ? "text-red-700" : ""}`}>{mill(tot(l))}</td>
    </tr>
  );

  return (
    <main className="mx-auto max-w-[96rem] p-4 sm:p-6">
      <h1 className="text-3xl font-black text-ranch-marron">Estado de resultados {anio}</h1>
      <p className="mb-3 text-sm text-ranch-marron/60">
        Lo calcula la app: <b>ventas</b> (taquilla, histórico y ventas fuera de taquilla) menos los <b>egresos registrados</b> (facturas y gastos pagados con la caja).
        Cifras en millones de pesos. Un egreso que no se registre en la app no aparece aquí.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {UNIDADES_PYG.map((u) => (
          <Link key={u.id} href={url({ unidad: u.id })} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${u.id === unidad ? "bg-ranch-marron text-ranch-crema" : "border border-ranch-marron/25 bg-white text-ranch-marron"}`}>{u.label}</Link>
        ))}
        <span className="mx-2 text-ranch-marron/30">|</span>
        {[anioHoy - 1, anioHoy].map((a) => (
          <Link key={a} href={url({ anio: String(a) })} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${a === anio ? "bg-ranch-dorado text-ranch-marron-oscuro" : "border border-ranch-marron/25 bg-white text-ranch-marron"}`}>{a}</Link>
        ))}
        <Link href="/admin/egresos" className="ml-auto text-sm text-ranch-marron underline">Ver egresos del mes →</Link>
      </div>

      {d.sinClasificar.n > 0 && (
        <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          ⚠ {d.sinClasificar.n} egreso(s) de caja sin clasificar por {formatearCOP(d.sinClasificar.total)} no están incluidos. <Link href="/admin/egresos/caja?ver=sin" className="font-semibold underline">Clasificarlos</Link>
        </p>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([["Ingresos", tot(p.totalIngresos)], ["Egresos", tot(p.totalEgresos)], ["Utilidad", tot(p.utilidad)]] as [string, number][]).map(([l, v]) => (
          <div key={l} className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
            <p className="text-xs uppercase text-ranch-marron/60">{l} {anio}</p>
            <p className={`text-xl font-black ${v < 0 ? "text-red-700" : "text-ranch-marron"}`}>{formatearCOP(v)}</p>
          </div>
        ))}
        <div className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
          <p className="text-xs uppercase text-ranch-marron/60">Margen</p>
          <p className="text-xl font-black text-ranch-marron">{tot(p.totalIngresos) ? `${((tot(p.utilidad) / tot(p.totalIngresos)) * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 })}%` : "—"}</p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead>
            <tr className="border-b-2 border-ranch-marron/20 text-xs uppercase text-ranch-marron/50">
              <th className="sticky left-0 bg-white py-1 pr-3 text-left">Cuenta</th>
              {meses.map((i) => <th key={i} className="px-2 py-1 text-right">{MESES[i]}</th>)}
              <th className="px-2 py-1 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr><td colSpan={nMeses + 2} className="pt-2 text-xs font-bold uppercase text-ranch-verde">Ingresos</td></tr>
            {p.ingresos.map((l) => <Fila key={l.nombre} l={l} />)}
            {p.devoluciones && <Fila l={p.devoluciones} />}
            <Fila l={p.totalIngresos} clase="bg-ranch-crema/50 font-bold" />
            <tr><td colSpan={nMeses + 2} className="pt-3 text-xs font-bold uppercase text-red-700">Egresos</td></tr>
            {!p.egresos.length && <tr><td colSpan={nMeses + 2} className="py-2 text-xs text-ranch-marron/50 normal-case">No hay egresos registrados en {anio}. Regístralos en Egresos → Registrar egresos.</td></tr>}
            {p.egresos.map((l) => [<Fila key={l.nombre} l={l} />, ...(l.detalle ?? []).map((dd) => <Fila key={`${l.nombre}-${dd.nombre}`} l={dd} sub />)])}
            <Fila l={p.totalEgresos} clase="bg-ranch-crema/50 font-bold" />
            <Fila l={p.utilidad} clase="border-t-2 border-ranch-marron/30 bg-ranch-crema font-black" />
            <tr className="text-xs text-ranch-marron/60">
              <td className="sticky left-0 bg-white py-0.5 pr-3">Margen</td>
              {meses.map((i) => <td key={i} className="px-2 py-0.5 text-right">{p.margen[i] === null ? "—" : `${(p.margen[i]! * 100).toLocaleString("es-CO", { maximumFractionDigits: 0 })}%`}</td>)}
              <td />
            </tr>
          </tbody>
        </table>
      </div>

      {d.contable && (
        <section className="mt-5 overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
          <h2 className="mb-1 font-bold text-ranch-marron">Comparación con contabilidad</h2>
          <p className="mb-2 text-xs text-ranch-marron/60">Lo que reportó contabilidad en los PDF cargados (todo el parque, incluida la granja) contra lo calculado por la app. Las diferencias son, sobre todo, egresos que todavía no se registran en la app.</p>
          <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
            <thead><tr className="border-b border-ranch-marron/20 text-xs uppercase text-ranch-marron/50"><th className="py-1 pr-3 text-left">Millones</th>{meses.map((i) => <th key={i} className="px-2 py-1 text-right">{MESES[i]}</th>)}</tr></thead>
            <tbody>
              {([
                ["Ingresos contabilidad", d.contable.ingresos], ["Egresos contabilidad", d.contable.egresos], ["Utilidad contabilidad", d.contable.utilidad],
                ["Utilidad calculada (app)", p.utilidad.meses],
              ] as [string, number[]][]).map(([n, v]) => (
                <tr key={n} className={`border-b border-ranch-marron/10 ${n.startsWith("Utilidad") ? "font-semibold" : ""}`}>
                  <td className="whitespace-nowrap py-0.5 pr-3">{n}</td>
                  {meses.map((i) => <td key={i} className={`px-2 py-0.5 text-right tabular-nums ${!d.contable!.mesesCargados.includes(i + 1) && !n.includes("app") ? "text-ranch-marron/25" : ""}`}>{d.contable!.mesesCargados.includes(i + 1) || n.includes("app") ? mill(v[i]) : "·"}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-ranch-marron/50">El estado de contabilidad detallado sigue en <Link href="/admin/reportes/estado-resultados" className="underline">Resultados → Estado de resultados contable</Link>.</p>
        </section>
      )}
    </main>
  );
}
