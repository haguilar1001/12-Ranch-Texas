import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota, fechaAMD } from "@/lib/tiempo";
import { formatearCOP, formatearMiles } from "@/lib/dinero/cop";
import { lineasBonos } from "@/lib/bonos/bonos-bd";
import { totalizar, ESTADOS_BONO, type EstadoBono } from "@/lib/bonos/bonos";
import { porVencer, ETIQUETA_ESTADO } from "@/lib/bonos/reportes";

export const dynamic = "force-dynamic";

const COLOR: Record<EstadoBono, string> = {
  vigente: "bg-green-100 text-green-800", por_vencer: "bg-amber-100 text-amber-800", vencido: "bg-red-100 text-red-800",
  agotado: "bg-gray-100 text-gray-700", anulado: "bg-gray-200 text-gray-500 line-through",
};

// Bonos empresariales: entregas a empresas, lo redimido, lo vencido y lo que queda por redimir.
export default async function BonosPage({ searchParams }: { searchParams: Promise<{ empresa?: string; anio?: string; lote?: string; estado?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const anio = /^\d{4}$/.test(sp.anio ?? "") ? Number(sp.anio) : undefined;
  const lote = /^\d+$/.test(sp.lote ?? "") ? Number(sp.lote) : undefined;
  const estado = ESTADOS_BONO.some((e) => e.id === sp.estado) ? (sp.estado as EstadoBono) : undefined;

  const [todas, empresas] = await Promise.all([
    lineasBonos(hoy, { clienteId: sp.empresa || undefined, anio, lote, incluirAnuladas: estado === "anulado" }),
    prisma.clienteCredito.findMany({ where: { lotes_bono: { some: {} } }, select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
  ]);
  const lineas = estado ? todas.filter((l) => l.estado === estado) : todas;
  const t = totalizar(lineas.map((l) => ({ cantidad: l.cantidad, redimido: l.redimido, vencido: l.vencido, vence: l.vence, anulada: l.anulada, valorParque: l.valorParque, valorRestaurante: l.valorRestaurante })), hoy);
  const pv = porVencer(lineas);
  const anios = [...new Set(todas.map((l) => l.anio))];
  const esAdmin = tieneRol(s.rol, "administrador");
  const campo = "rounded border px-2 py-1 text-sm";

  return (
    <main className="mx-auto max-w-7xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Bonos empresariales</h1>
        <span className="flex flex-wrap gap-3 text-sm">
          <Link href="/admin/bonos/nueva" className="rounded bg-ranch-marron px-3 py-1 font-bold text-ranch-crema">+ Nueva entrega</Link>
          <Link href="/admin/bonos/paquetes" className="underline">Paquetes y valores</Link>
          <Link href="/admin/bonos/cierre" className="underline">Cierre de vencidos</Link>
          <a href={`/admin/bonos/xlsx?${new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][])}`} className="underline">Excel de saldos</a>
        </span>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">Bonos de taquilla y restaurante vendidos por adelantado a empresas. Lo que vence sin redimirse es ingreso del parque{esAdmin ? "" : " (lo cierra el administrador)"}.</p>

      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi t="Bonos entregados" v={formatearMiles(t.entregado)} />
        <Kpi t="Redimidos" v={formatearMiles(t.redimido)} />
        <Kpi t="Vencidos (cerrados)" v={formatearMiles(t.vencido)} />
        <Kpi t="Saldo por redimir" v={formatearMiles(t.saldo)} fuerte />
        <Kpi t="Vencen en 30 días o menos" v={formatearMiles(pv.cantidad)} sub={formatearCOP(pv.valor)} alerta={pv.cantidad > 0} />
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi t="Saldo en $ parque" v={formatearCOP(t.valorSaldo.parque)} />
        <Kpi t="Saldo en $ restaurante" v={formatearCOP(t.valorSaldo.restaurante)} />
        <Kpi t="Vencido sin cerrar" v={formatearMiles(t.saldoVencidoSinCerrar)} sub="bonos con fecha pasada, pendientes de cierre" alerta={t.saldoVencidoSinCerrar > 0} />
        <Kpi t="Ingreso por vencidos (parque)" v={formatearCOP(t.valorVencido.parque)} sub={`restaurante ${formatearCOP(t.valorVencido.restaurante)} (no es ingreso del parque)`} />
      </div>

      <form method="get" className="mb-3 flex flex-wrap items-end gap-2 rounded-xl border border-ranch-marron/15 bg-white p-3 text-sm">
        <label>Empresa<br /><select name="empresa" defaultValue={sp.empresa ?? ""} className={campo}><option value="">Todas</option>{empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
        <label>Año<br /><select name="anio" defaultValue={sp.anio ?? ""} className={campo}><option value="">Todos</option>{anios.map((a) => <option key={a} value={a}>{a}</option>)}</select></label>
        <label>Lote<br /><input name="lote" defaultValue={sp.lote ?? ""} inputMode="numeric" className={`${campo} w-28`} /></label>
        <label>Estado<br /><select name="estado" defaultValue={sp.estado ?? ""} className={campo}><option value="">Todos</option>{ESTADOS_BONO.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select></label>
        <button className="rounded bg-ranch-marron px-3 py-1 font-bold text-ranch-crema">Filtrar</button>
        <Link href="/admin/bonos" className="px-2 py-1 underline">Limpiar</Link>
      </form>

      <div className="overflow-x-auto rounded-xl border border-ranch-marron/15 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-ranch-marron/5 text-left text-xs uppercase text-ranch-marron/70">
            <tr><th className="p-2">Empresa</th><th className="p-2">Lote</th><th className="p-2">Paquete</th><th className="p-2">Entrega</th><th className="p-2">Vence</th>
              <th className="p-2 text-right">Entregados</th><th className="p-2 text-right">Redimidos</th><th className="p-2 text-right">Vencidos</th><th className="p-2 text-right">Saldo</th><th className="p-2 text-right">Saldo $</th><th className="p-2">Estado</th></tr>
          </thead>
          <tbody>
            {lineas.length === 0 && <tr><td colSpan={11} className="p-6 text-center text-ranch-marron/60">No hay bonos con esos filtros.</td></tr>}
            {lineas.map((l) => (
              <tr key={l.detalleId} className="border-t border-ranch-marron/10">
                <td className="p-2">{l.cliente}</td>
                <td className="p-2 whitespace-nowrap"><Link href={`/admin/bonos/lote/${l.anio}/${l.lote}`} className="font-bold underline">{l.lote}</Link> <span className="text-ranch-marron/50">/{l.anio}</span></td>
                <td className="p-2">{l.paquete}{l.descripcion ? <span className="text-ranch-marron/60"> · {l.descripcion}</span> : null}</td>
                <td className="p-2 whitespace-nowrap">{fechaAMD(l.fechaEntrega)}</td>
                <td className="p-2 whitespace-nowrap">{fechaAMD(l.vence)}</td>
                <td className="p-2 text-right">{formatearMiles(l.cantidad)}</td><td className="p-2 text-right">{formatearMiles(l.redimido)}</td><td className="p-2 text-right">{formatearMiles(l.vencido)}</td>
                <td className="p-2 text-right font-bold">{formatearMiles(l.saldo)}</td>
                <td className="p-2 text-right whitespace-nowrap">{formatearCOP(l.saldo * (l.valorParque + l.valorRestaurante))}</td>
                <td className="p-2"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${COLOR[l.estado]}`}>{ETIQUETA_ESTADO[l.estado]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

function Kpi({ t, v, sub, fuerte, alerta }: { t: string; v: string; sub?: string; fuerte?: boolean; alerta?: boolean }) {
  return (
    <div className={`rounded-2xl p-4 ${fuerte ? "bg-ranch-marron text-ranch-crema" : alerta ? "border-2 border-amber-300 bg-amber-50" : "border-2 border-ranch-marron/15 bg-white"}`}>
      <p className={`text-xs uppercase ${fuerte ? "opacity-70" : "text-ranch-marron/60"}`}>{t}</p>
      <p className="whitespace-nowrap text-xl font-black tabular-nums sm:text-2xl lg:text-xl xl:text-2xl 2xl:text-3xl">{v}</p>
      {sub ? <p className="text-xs opacity-70">{sub}</p> : null}
    </div>
  );
}
