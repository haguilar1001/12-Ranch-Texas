import Link from "next/link";
import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { formatearCOP, formatearMiles } from "@/lib/dinero/cop";
import { egresosEntre } from "@/lib/egresos/egresos";
import Barras from "@/components/Barras";

export const dynamic = "force-dynamic";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Egresos del mes en un solo lugar: facturas y pagos registrados + gastos pagados con la caja.
export default async function EgresosPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "consulta")) return <main className="p-6">Sin acceso.</main>;
  const hoy = fechaBogota();
  const { mes: m } = await searchParams;
  const mes = /^\d{4}-\d{2}$/.test(m ?? "") ? m! : hoy.slice(0, 7);
  const [a, mm] = mes.split("-").map(Number);
  const desde = new Date(`${mes}-01T00:00:00-05:00`);
  const hasta = new Date(`${mm === 12 ? a + 1 : a}-${String(mm === 12 ? 1 : mm + 1).padStart(2, "0")}-01T00:00:00-05:00`);
  const e = await egresosEntre(desde, hasta);
  const parque = e.egresos.filter((x) => !x.granja), granja = e.egresos.filter((x) => x.granja);
  const porPagar = e.egresos.filter((x) => x.pendiente).reduce((t, x) => t + x.valor, 0);
  const card = "rounded-2xl border-2 border-ranch-marron/15 bg-white";
  // El cuadro es de un mes: basta el día (con el día de la semana).
  const dia = (f: string) => {
    const d = new Date(`${f}T12:00:00-05:00`);
    return { n: d.getUTCDate(), sem: d.toLocaleDateString("es-CO", { weekday: "short", timeZone: "America/Bogota" }).replace(".", "") };
  };

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Egresos de {MESES[mm - 1]} {a}</h1>
        <div className="flex gap-2">
          <Link href="/admin/gastos" className="rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema">+ Registrar egreso</Link>
          <Link href="/admin/egresos/caja" className="rounded-lg border border-ranch-marron/30 px-3 py-2 text-sm font-semibold text-ranch-marron">Egresos de caja</Link>
        </div>
      </div>
      <p className="mb-3 text-sm text-ranch-marron/60">Facturas y pagos registrados en Egresos, más lo que se pagó con plata de la caja (los egresos de caja que son gasto). Esto es lo que entra al estado de resultados.</p>
      <form method="get" className="mb-4 flex items-end gap-2">
        <label className="text-xs text-ranch-marron/70">Mes<br /><input type="month" name="mes" defaultValue={mes} max={hoy.slice(0, 7)} className="rounded-lg border border-ranch-marron/30 px-3 py-2 text-sm" /></label>
        <button className="rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema">Ver</button>
      </form>

      {e.sinClasificar.n > 0 && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          ⚠ Hay <b>{e.sinClasificar.n} egreso(s) de caja sin clasificar</b> por {formatearCOP(e.sinClasificar.total)}: no se sabe si son gasto, recaudo o devolución, así que no entran a los egresos.{" "}
          <Link href="/admin/egresos/caja?ver=sin" className="font-semibold underline">Clasificarlos</Link>
        </p>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {([
          ["Egresos del parque", formatearCOP(parque.reduce((t, x) => t + x.valor, 0)), `${parque.length} registro(s)`],
          ["Egresos de la granja", formatearCOP(granja.reduce((t, x) => t + x.valor, 0)), "Unidad aparte"],
          ["Por pagar", formatearCOP(porPagar), "Facturas pendientes del mes"],
          ["Recaudos de caja", formatearCOP(e.recaudos.total), `${e.recaudos.n} entregas de efectivo · no son gasto`],
          ["Devoluciones a clientes", formatearCOP(e.devoluciones.total), "Restan de las ventas"],
        ] as [string, string, string][]).map(([l, v, sub]) => (
          <div key={l} className={`${card} p-3`}><p className="text-xs uppercase text-ranch-marron/60">{l}</p><p className="text-xl font-black text-ranch-marron">{v}</p><p className="text-xs text-ranch-marron/50">{sub}</p></div>
        ))}
      </div>

      <section className={`${card} mb-4 p-4`}>
        <h2 className="mb-3 font-bold text-ranch-marron">Por grupo de rubro</h2>
        <Barras datos={e.porGrupo.map((g) => ({ etiqueta: g.grupo, valor: g.valor }))} vacio="Sin egresos en el mes." izquierda totalizar />
      </section>
      <section className={`${card} overflow-x-auto`}>
          <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
            <thead><tr className="border-b border-ranch-marron/15 text-left text-xs uppercase text-ranch-marron/50">
              <th className="px-3 py-1">Día</th><th className="px-3 py-1">Egreso</th><th className="px-3 py-1">Rubro</th><th className="px-3 py-1 text-right">Valor</th><th className="px-3 py-1">Estado</th>
            </tr></thead>
            <tbody>
              {!e.egresos.length && <tr><td colSpan={5} className="px-3 py-6 text-center text-ranch-marron/50 normal-case">No hay egresos registrados en el mes.</td></tr>}
              {e.egresos.map((x) => (
                <tr key={`${x.origen}-${x.id}`} className="border-b border-ranch-marron/10 align-top">
                  <td className="whitespace-nowrap px-3 py-0.5 tabular-nums"><b>{dia(x.fecha).n}</b> <span className="text-xs uppercase text-ranch-marron/50">{dia(x.fecha).sem}</span></td>
                  <td className="px-3 py-0.5">
                    <span className={`mr-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${x.origen === "caja" ? "bg-ranch-crema text-ranch-marron" : "bg-blue-50 text-blue-800"}`}>{x.origen === "caja" ? "Caja" : "Factura"}</span>
                    {x.descripcion}{x.tercero && <span className="ml-2 text-xs text-ranch-marron/50">{x.tercero}</span>}
                  </td>
                  <td className="px-3 py-0.5 text-xs">{x.ruta}{x.granja && <span className="ml-1 text-ranch-verde">· granja</span>}</td>
                  <td className="whitespace-nowrap px-3 py-0.5 text-right tabular-nums"><b>{formatearCOP(x.valor)}</b></td>
                  <td className="whitespace-nowrap px-3 py-0.5 text-xs font-semibold uppercase">{x.pendiente ? <span className="text-amber-700">Por pagar</span> : <span className="text-ranch-verde">Pagado</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
      </section>
      <p className="mt-3 text-xs text-ranch-marron/50">{formatearMiles(e.egresos.length)} egreso(s) · total {formatearCOP(e.total)}. Los recaudos de caja son efectivo que se lleva a la oficina: no son gasto y no entran al estado de resultados.</p>
    </main>
  );
}
