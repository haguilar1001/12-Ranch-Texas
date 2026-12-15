import Link from "next/link";
import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota, fechaAMD } from "@/lib/tiempo";
import { formatearCOP } from "@/lib/dinero/cop";
import { conceptosRetencion, retencionesDelMes, valorUvt } from "@/lib/cxp/cxp-bd";
import RetencionesClient from "./RetencionesClient";

export const dynamic = "force-dynamic";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Retenciones practicadas en el mes (para declarar) y configuración de conceptos y UVT.
export default async function RetencionesPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const mes = /^\d{4}-\d{2}$/.test(sp.mes ?? "") ? sp.mes! : hoy.slice(0, 7);
  const [a, m] = mes.split("-").map(Number);
  const [r, conceptos, uvt] = await Promise.all([retencionesDelMes(mes), conceptosRetencion(false), valorUvt(Number(hoy.slice(0, 4)))]);
  const mesAnt = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
  const mesSig = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Retenciones</h1>
        <Link href="/admin/cxp" className="text-sm text-ranch-marron underline">← Cuentas por pagar</Link>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">Lo que el parque retuvo a sus proveedores y debe declarar y pagar a la DIAN (retefuente) y al municipio (reteICA).</p>

      <div className="mb-3 flex items-center gap-2">
        <Link href={`?mes=${mesAnt}`} className="rounded border bg-white px-2 py-1 text-sm">‹</Link>
        <span className="min-w-36 text-center font-bold capitalize text-ranch-marron">{MESES[m - 1]} {a}</span>
        <Link href={`?mes=${mesSig}`} className="rounded border bg-white px-2 py-1 text-sm">›</Link>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {([["Retención en la fuente", r.totalRetefuente], ["ReteICA", r.totalReteica], ["Otras retenciones", r.totalOtras]] as [string, number][]).map(([l, v]) => (
          <div key={l} className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
            <p className="text-xs uppercase text-ranch-marron/60">{l}</p>
            <p className="text-2xl font-black text-ranch-marron">{formatearCOP(v)}</p>
          </div>
        ))}
      </div>

      <section className="mb-4 overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <h2 className="mb-2 font-bold text-ranch-marron">Por concepto (para el formulario de declaración)</h2>
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Tipo</th><th>Concepto</th><th className="text-right">Facturas</th><th className="text-right">Base</th><th className="text-right">Retenido</th></tr></thead>
          <tbody>
            {r.resumen.map((x) => (
              <tr key={`${x.tipo}-${x.concepto}`} className="border-t border-ranch-marron/10">
                <td className="py-0.5">{x.tipo === "retefuente" ? "Retefuente" : "ReteICA"}</td><td>{x.concepto}</td>
                <td className="text-right">{x.n}</td><td className="text-right">{formatearCOP(x.base)}</td><td className="text-right font-semibold">{formatearCOP(x.valor)}</td>
              </tr>
            ))}
            {!r.resumen.length && <tr><td colSpan={5} className="py-2 text-ranch-marron/40 normal-case">No hay retenciones en {MESES[m - 1]}.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="mb-6 overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
        <h2 className="mb-2 font-bold text-ranch-marron">Detalle por factura (para los certificados)</h2>
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-xs uppercase text-ranch-marron/50"><th className="py-1">Fecha</th><th>Proveedor</th><th>NIT</th><th>Factura</th><th className="text-right">Base</th><th className="text-right">Retefuente</th><th className="text-right">ReteICA</th></tr></thead>
          <tbody>
            {r.detalle.map((d) => (
              <tr key={d.id} className="border-t border-ranch-marron/10">
                <td className="py-0.5">{fechaAMD(d.fecha)}</td><td>{d.proveedor}</td><td>{d.nit ?? "—"}</td><td>{d.numero ?? "—"}</td>
                <td className="text-right">{formatearCOP(d.base)}</td>
                <td className="text-right">{d.retefuente ? formatearCOP(d.retefuente) : ""}<span className="ml-2 text-xs text-ranch-marron/50">{d.conceptoRetefuente}</span></td>
                <td className="text-right">{d.reteica ? formatearCOP(d.reteica) : ""}</td>
              </tr>
            ))}
            {!r.detalle.length && <tr><td colSpan={7} className="py-2 text-ranch-marron/40 normal-case">Sin facturas con retención.</td></tr>}
          </tbody>
        </table>
      </section>

      <RetencionesClient admin={tieneRol(s.rol, "administrador")} anio={Number(hoy.slice(0, 4))} uvt={uvt.anio === Number(hoy.slice(0, 4)) ? uvt.valor : 0} uvtReferencia={uvt} conceptos={conceptos} />
    </main>
  );
}
