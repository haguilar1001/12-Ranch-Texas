import Link from "next/link";
import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { formatearCOP } from "@/lib/dinero/cop";
import { totalPorSemana, acumulado, type FilaFlujo } from "@/lib/flujo/flujo";
import { flujoDelMes, proyeccion } from "@/lib/flujo/flujo-bd";

export const dynamic = "force-dynamic";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const mill = (v: number) => (v === 0 ? "—" : `${v < 0 ? "−" : ""}${(Math.abs(v) / 1e6).toLocaleString("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`);

// Flujo de caja: lo que entró y salió de verdad en el mes, por semana, y la proyección de las próximas semanas.
export default async function FlujoPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "consulta")) return <main className="p-6">Sin acceso.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const mes = /^\d{4}-\d{2}$/.test(sp.mes ?? "") && sp.mes! <= hoy.slice(0, 7) ? sp.mes! : hoy.slice(0, 7);
  const [a, m] = mes.split("-").map(Number);
  const mesAnt = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
  const mesSig = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
  const [f, p] = await Promise.all([flujoDelMes(mes), proyeccion(hoy)]);

  const n = f.semanas.length;
  const ent = totalPorSemana(f.entradas, n), sal = totalPorSemana(f.salidas, n);
  const neto = ent.map((v, i) => v - sal[i]);
  const tEnt = ent.reduce((t, v) => t + v, 0), tSal = sal.reduce((t, v) => t + v, 0);
  const np = p.semanas.length;
  const pEnt = totalPorSemana(p.entradas, np), pSal = totalPorSemana(p.salidas, np);
  const pNeto = pEnt.map((v, i) => v - pSal[i]);

  const Filas = ({ filas, cols, signo = 1 }: { filas: FilaFlujo[]; cols: number; signo?: 1 | -1 }) => (
    <>
      {filas.map((r) => (
        <tr key={r.concepto} className="border-b border-ranch-marron/10">
          <td className="whitespace-nowrap py-0.5 pr-3 pl-3">{r.concepto}</td>
          {r.valores.slice(0, cols).map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{mill(v * signo)}</td>)}
          <td className="px-2 text-right font-semibold tabular-nums">{mill(r.total * signo)}</td>
        </tr>
      ))}
    </>
  );
  const Total = ({ l, vals, clase }: { l: string; vals: number[]; clase: string }) => (
    <tr className={clase}>
      <td className="py-0.5 pr-3">{l}</td>
      {vals.map((v, i) => <td key={i} className={`px-2 text-right tabular-nums ${v < 0 ? "text-red-700" : ""}`}>{mill(v)}</td>)}
      <td className={`px-2 text-right tabular-nums ${vals.reduce((t, v) => t + v, 0) < 0 ? "text-red-700" : ""}`}>{mill(vals.reduce((t, v) => t + v, 0))}</td>
    </tr>
  );

  return (
    <main className="mx-auto max-w-[96rem] p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Flujo de caja</h1>
        <Link href="/admin/tesoreria" className="text-sm text-ranch-marron underline">← Tesorería</Link>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">
        Lo que <b>entró</b> y <b>salió</b> de verdad, en millones de pesos. Las ventas a crédito no cuentan el día de la venta, sino cuando el cliente paga;
        las facturas cuentan el día que se pagan. Los recaudos y consignaciones son plata que se mueve entre cajas: no cuentan.
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href={`?mes=${mesAnt}`} className="rounded border bg-white px-2 py-1">‹</Link>
        <span className="min-w-40 text-center text-lg font-bold capitalize text-ranch-marron">{MESES[m - 1]} {a}</span>
        {mes < hoy.slice(0, 7) && <Link href={`?mes=${mesSig}`} className="rounded border bg-white px-2 py-1">›</Link>}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([["Entró", tEnt, "text-ranch-verde"], ["Salió", tSal, "text-red-700"], ["Flujo neto", tEnt - tSal, tEnt - tSal < 0 ? "text-red-700" : "text-ranch-marron"]] as [string, number, string][]).map(([l, v, c]) => (
          <div key={l} className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-3"><p className="text-xs uppercase text-ranch-marron/60">{l}</p><p className={`text-2xl font-black ${c}`}>{formatearCOP(v)}</p></div>
        ))}
        <div className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
          <p className="text-xs uppercase text-ranch-marron/60">Saldo en cuentas</p>
          {f.saldoIni !== null || f.saldoFin !== null ? (
            <p className="text-sm">Inicio {f.saldoIni !== null ? formatearCOP(f.saldoIni) : "—"}<br />Cierre <b>{f.saldoFin !== null ? formatearCOP(f.saldoFin) : "—"}</b></p>
          ) : <p className="text-xs text-ranch-marron/50">Cuando crees las cuentas en <Link href="/admin/tesoreria" className="underline">Tesorería</Link> verás aquí el saldo real al inicio y al cierre.</p>}
        </div>
      </div>
      {f.ventasACredito > 0 && <p className="mb-3 rounded-lg bg-ranch-crema px-3 py-2 text-sm">Además se vendieron {formatearCOP(f.ventasACredito)} a crédito este mes: entran al flujo cuando el cliente pague.</p>}

      <section className="mb-6 overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="border-b-2 border-ranch-marron/20 text-xs uppercase text-ranch-marron/50"><th className="py-1 text-left">Millones</th>{f.semanas.map((s) => <th key={s.desde} className="px-2 text-right">{s.label}</th>)}<th className="px-2 text-right">Mes</th></tr></thead>
          <tbody>
            <tr><td colSpan={n + 2} className="pt-2 text-xs font-bold uppercase text-ranch-verde">Entradas</td></tr>
            <Filas filas={f.entradas} cols={n} />
            <Total l="Total entradas" vals={ent} clase="bg-ranch-crema/50 font-bold" />
            <tr><td colSpan={n + 2} className="pt-3 text-xs font-bold uppercase text-red-700">Salidas</td></tr>
            <Filas filas={f.salidas} cols={n} />
            <Total l="Total salidas" vals={sal} clase="bg-ranch-crema/50 font-bold" />
            <Total l="Flujo neto" vals={neto} clase="border-t-2 border-ranch-marron/30 bg-ranch-crema font-black" />
            {f.saldoIni !== null && <Total l="Saldo acumulado (cuentas)" vals={acumulado(f.saldoIni, neto)} clase="text-xs text-ranch-marron/70" />}
          </tbody>
        </table>
        {!f.entradas.length && !f.salidas.length && <p className="py-3 text-sm text-ranch-marron/50">Sin movimientos este mes.</p>}
      </section>

      <h2 className="mb-1 text-xl font-black text-ranch-marron">Próximas 8 semanas</h2>
      <p className="mb-3 text-sm text-ranch-marron/60">Lo que nos deben (cartera y arriendos) contra lo que debemos (facturas y extras), por la fecha en que vence o está programado. Lo vencido va en esta semana. No incluye las ventas que todavía no se han hecho.</p>
      <section className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="border-b-2 border-ranch-marron/20 text-xs uppercase text-ranch-marron/50"><th className="py-1 text-left">Millones</th>{p.semanas.map((s) => <th key={s.desde} className="px-2 text-right">{s.label}</th>)}<th className="px-2 text-right">Total</th></tr></thead>
          <tbody>
            <tr><td colSpan={np + 2} className="pt-2 text-xs font-bold uppercase text-ranch-verde">Por cobrar</td></tr>
            <Filas filas={p.entradas} cols={np} />
            {!p.entradas.length && <tr><td colSpan={np + 2} className="py-1 pl-3 text-xs text-ranch-marron/40 normal-case">Nada por cobrar.</td></tr>}
            <tr><td colSpan={np + 2} className="pt-3 text-xs font-bold uppercase text-red-700">Por pagar</td></tr>
            <Filas filas={p.salidas} cols={np} />
            {!p.salidas.length && <tr><td colSpan={np + 2} className="py-1 pl-3 text-xs text-ranch-marron/40 normal-case">Nada por pagar.</td></tr>}
            <Total l="Neto comprometido" vals={pNeto} clase="border-t-2 border-ranch-marron/30 bg-ranch-crema font-black" />
            {p.saldoHoy !== null && <Total l="Saldo proyectado (cuentas)" vals={acumulado(p.saldoHoy, pNeto)} clase="text-xs text-ranch-marron/70" />}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-ranch-marron/50">Para pagar a tiempo: <Link href="/admin/cxp/programacion" className="underline">Programación de pagos</Link> · Para cobrar: <Link href="/admin/cxc" className="underline">Cuentas por cobrar</Link></p>
      </section>
    </main>
  );
}
