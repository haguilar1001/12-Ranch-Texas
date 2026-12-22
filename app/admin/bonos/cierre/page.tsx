import Link from "next/link";
import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota, fechaAMD } from "@/lib/tiempo";
import { formatearCOP, formatearMiles } from "@/lib/dinero/cop";
import { lineasBonos, ingresosPorVencimiento } from "@/lib/bonos/bonos-bd";
import { previsualizarCierre } from "@/lib/bonos/reportes";
import CierreClient from "./CierreClient";

export const dynamic = "force-dynamic";

const esDia = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

// Cierre de vencidos: pasa a ingreso del parque el saldo de las entregas ya vencidas.
export default async function CierrePage({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const desde = esDia(sp.desde) ? sp.desde! : `${hoy.slice(0, 4)}-01-01`;
  const hasta = esDia(sp.hasta) ? sp.hasta! : hoy;
  const [lineas, ing] = await Promise.all([lineasBonos(hoy), ingresosPorVencimiento(desde, hasta)]);
  const prev = previsualizarCierre(lineas, hoy);
  const campo = "rounded border px-2 py-1 text-sm";

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6">
      <Link href="/admin/bonos" className="text-sm underline">← Bonos empresariales</Link>
      <h1 className="mb-1 text-3xl font-black text-ranch-marron">Cierre de vencidos</h1>
      <p className="mb-4 text-sm text-ranch-marron/60">Los bonos no redimidos de entregas cuya vigencia ya pasó se convierten en ingreso del parque. El día del vencimiento todavía se redime. Cerrar no se puede deshacer.</p>

      <CierreClient prev={prev} puedeCerrar={tieneRol(s.rol, "administrador")} />

      <h2 className="mb-2 mt-8 text-lg font-black text-ranch-marron">Ingresos por vencimiento</h2>
      <form method="get" className="mb-3 flex flex-wrap items-end gap-2 text-sm">
        <label>Desde<br /><input type="date" name="desde" defaultValue={desde} className={campo} /></label>
        <label>Hasta<br /><input type="date" name="hasta" defaultValue={hasta} className={campo} /></label>
        <button className="rounded bg-ranch-marron px-3 py-1 font-bold text-ranch-crema">Ver</button>
      </form>
      <p className="mb-2 text-sm">Por fecha de vencimiento, del {fechaAMD(desde)} al {fechaAMD(hasta)}. El ingreso es solo la parte de parque: la empresa le paga al parque solo el parque y el restaurante cobra aparte.</p>
      <div className="overflow-x-auto rounded-xl border border-ranch-marron/15 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-ranch-marron/5 text-left text-xs uppercase text-ranch-marron/70">
            <tr><th className="p-2">Empresa</th><th className="p-2 text-right">Bonos</th><th className="p-2 text-right">Ingreso del parque</th><th className="p-2 text-right font-normal normal-case">Restaurante (no es ingreso del parque)</th></tr>
          </thead>
          <tbody>
            {ing.porEmpresa.length === 0 && <tr><td colSpan={4} className="p-4 text-center text-ranch-marron/60">No hay vencimientos cerrados en ese rango.</td></tr>}
            {ing.porEmpresa.map((x) => (
              <tr key={x.clienteId} className="border-t border-ranch-marron/10">
                <td className="p-2">{x.cliente}</td><td className="p-2 text-right">{formatearMiles(x.cantidad)}</td>
                <td className="p-2 text-right font-bold">{formatearCOP(x.ingresoParque)}</td><td className="p-2 text-right text-ranch-marron/50">{formatearCOP(x.restauranteInformativo)}</td>
              </tr>
            ))}
          </tbody>
          {ing.porEmpresa.length > 0 && (
            <tfoot><tr className="border-t-2 border-ranch-marron/20 font-bold">
              <td className="p-2">Total</td><td className="p-2 text-right">{formatearMiles(ing.total.cantidad)}</td>
              <td className="p-2 text-right">{formatearCOP(ing.total.ingresoParque)}</td><td className="p-2 text-right font-normal text-ranch-marron/50">{formatearCOP(ing.total.restauranteInformativo)}</td>
            </tr></tfoot>
          )}
        </table>
      </div>
    </main>
  );
}
