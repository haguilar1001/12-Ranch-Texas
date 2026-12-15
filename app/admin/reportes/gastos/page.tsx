import { redirect } from "next/navigation";
import FormularioFiltros from "../FormularioFiltros";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { rubrosPlano } from "@/lib/gastos/rubros";
import { fechaBogota } from "@/lib/tiempo";
import { formatearCOP } from "@/lib/dinero/cop";
import Barras from "@/components/Barras";
import { rankingConsumo, type FilaConsumo } from "@/lib/gastos/consumo";
import { presupuestoPorCuenta } from "@/lib/presupuesto/cuentas-app";
import { formatearNumero } from "@/lib/dinero/numero";

export const dynamic = "force-dynamic";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export default async function ReporteGastosPage({ searchParams }: { searchParams: Promise<{ anio?: string; mes?: string; grupo?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "consulta")) return <main className="p-6">Sin acceso.</main>;

  const hoy = fechaBogota();
  const sp = await searchParams;
  const anio = parseInt(sp.anio ?? hoy.slice(0, 4), 10);
  const mes = parseInt(sp.mes ?? hoy.slice(5, 7), 10);

  const inicio = new Date(`${anio}-${String(mes).padStart(2, "0")}-01T00:00:00-05:00`);
  const nAnio = mes === 12 ? anio + 1 : anio;
  const nMes = mes === 12 ? 1 : mes + 1;
  const fin = new Date(`${nAnio}-${String(nMes).padStart(2, "0")}-01T00:00:00-05:00`);

  const rubros = await rubrosPlano();
  const grupoDeRubro = new Map(rubros.map((r) => [r.id, { grupo: r.grupo, grupoId: r.grupoId, ruta: r.path.split(" / ") }]));

  const [gastos, ventasAgg, archivoPres] = await Promise.all([
    prisma.gasto.findMany({
      where: { fecha_gasto: { gte: inicio, lt: fin }, estado: { not: "anulado" } },
      select: {
        rubro_gasto_id: true, total: true, area_id: true, solicitante_id: true,
        area: { select: { nombre: true } }, solicitante: { select: { nombre: true } },
      },
    }),
    prisma.venta.aggregate({ where: { estado: "completada", creado_en: { gte: inicio, lt: fin } }, _sum: { total_cobrado: true } }),
    // El presupuesto del año que se cargó en Archivos de contabilidad (cuentas del P&G, valor mensual).
    prisma.archivoCargado.findFirst({ where: { tipo: "presupuesto", estado: "procesado", anio }, orderBy: { creado_en: "desc" }, select: { id: true } }),
  ]);
  const lineasPres = archivoPres
    ? await prisma.presupuestoPygLinea.findMany({ where: { archivo_id: archivoPres.id, seccion: "gasto" }, select: { cuenta: true, valor: true } })
    : [];

  // Ejecutado por grupo de rubros de la app (barras de abajo y resultado del mes).
  const ejec = new Map<string, { grupo: string; monto: number }>();
  for (const g of gastos) {
    const gr = grupoDeRubro.get(g.rubro_gasto_id);
    if (!gr) continue;
    const acc = ejec.get(gr.grupoId) ?? { grupo: gr.grupo, monto: 0 };
    acc.monto += g.total;
    ejec.set(gr.grupoId, acc);
  }
  const filas = [...ejec.values()].map((x) => ({ grupo: x.grupo, ejecutado: x.monto })).sort((a, b) => b.ejecutado - a.ejecutado);

  // Presupuesto vs. ejecutado por CUENTA del presupuesto: cada rubro de la app suma a su cuenta.
  const porCuenta = presupuestoPorCuenta(
    lineasPres,
    gastos.flatMap((g) => { const gr = grupoDeRubro.get(g.rubro_gasto_id); return gr ? [{ ruta: gr.ruta, valor: g.total }] : []; }),
  );
  const totPres = porCuenta.reduce((t, f) => t + f.presupuesto, 0);
  const totEjec = porCuenta.reduce((t, f) => t + f.ejecutado, 0);
  const pctEjec = (e: number, p: number) => (p ? `${Math.round((e / p) * 100)}%` : "—");

  const totalGastos = filas.reduce((a, f) => a + f.ejecutado, 0);

  // ---- ¿Dónde se consume más y quién pide más? (opcionalmente, solo un grupo: p. ej. Insumos).
  const grupos = [...new Map(rubros.map((r) => [r.grupoId, r.grupo])).entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  const grupoSel = sp.grupo && grupos.some(([id]) => id === sp.grupo) ? sp.grupo : "";
  const delGrupo = grupoSel ? gastos.filter((g) => grupoDeRubro.get(g.rubro_gasto_id)?.grupoId === grupoSel) : gastos;
  const porArea = rankingConsumo(delGrupo.map((g) => ({ clave: g.area_id, nombre: g.area?.nombre ?? null, total: g.total })));
  const porSolicitante = rankingConsumo(delGrupo.map((g) => ({ clave: g.solicitante_id, nombre: g.solicitante?.nombre ?? null, total: g.total })));
  const ingresos = ventasAgg._sum.total_cobrado ?? 0;
  const resultado = ingresos - totalGastos;

  return (
    <main className="mx-auto max-w-5xl p-4">
      <h1 className="mb-1 text-2xl font-black text-ranch-marron">Reporte de gastos</h1>
      <FormularioFiltros className="mb-4 flex gap-2 text-sm">
        <select name="mes" defaultValue={mes} className="rounded border px-2 py-1">
          {MESES.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
        </select>
        <select name="anio" defaultValue={anio} className="rounded border px-2 py-1">
          {[2024, 2025, 2026].map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <select name="grupo" defaultValue={grupoSel} className="rounded border px-2 py-1">
          <option value="">Todos los grupos</option>
          {grupos.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
        </select>
      </FormularioFiltros>

      <section className="mb-4 rounded-xl border-2 border-ranch-marron/20 bg-white p-4">
        <h2 className="mb-2 font-bold text-ranch-marron">Presupuesto vs. ejecutado — {MESES[mes - 1]} {anio}</h2>
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead><tr className="text-left text-[11px] text-ranch-marron/60"><th className="py-1">Cuenta del presupuesto</th><th className="text-right">Presupuesto</th><th className="text-right">Ejecutado</th><th className="text-right">%</th><th className="text-right">Diferencia</th></tr></thead>
          <tbody>
            {porCuenta.map((f) => {
              const pasado = f.presupuesto > 0 && f.ejecutado > f.presupuesto;
              return (
                <tr key={f.cuenta} className={`border-t border-ranch-marron/10 align-top ${f.sinPresupuesto ? "bg-amber-50/60" : ""}`}>
                  <td className="py-0.5 pr-2">
                    {f.cuenta}{f.sinPresupuesto && <span className="ml-1 normal-case text-amber-700">· sin presupuesto</span>}
                    {f.rubros.length > 0 && <span className="ml-2 text-[10px] normal-case text-ranch-marron/45">{f.rubros.join(" · ")}</span>}
                  </td>
                  <td className="whitespace-nowrap py-0.5 text-right tabular-nums">{f.presupuesto ? formatearCOP(f.presupuesto) : "—"}</td>
                  <td className="whitespace-nowrap py-0.5 text-right tabular-nums">{f.ejecutado ? formatearCOP(f.ejecutado) : "—"}</td>
                  <td className={`whitespace-nowrap py-0.5 text-right tabular-nums ${pasado ? "font-semibold text-red-600" : "text-ranch-marron/60"}`}>{pctEjec(f.ejecutado, f.presupuesto)}</td>
                  <td className={`whitespace-nowrap py-0.5 text-right tabular-nums ${pasado ? "text-red-600" : "text-ranch-marron/70"}`}>{f.presupuesto ? formatearCOP(f.presupuesto - f.ejecutado) : "—"}</td>
                </tr>
              );
            })}
            {porCuenta.length === 0 && <tr><td colSpan={5} className="py-2 normal-case text-ranch-marron/40">Sin presupuesto ni gastos en el periodo.</td></tr>}
            {porCuenta.length > 1 && (
              <tr className="border-t-2 border-ranch-marron/20 font-bold text-ranch-marron">
                <td className="py-0.5">Total</td>
                <td className="whitespace-nowrap text-right tabular-nums">{totPres ? formatearCOP(totPres) : "—"}</td>
                <td className="whitespace-nowrap text-right tabular-nums">{formatearCOP(totEjec)}</td>
                <td className="text-right tabular-nums">{pctEjec(totEjec, totPres)}</td>
                <td className="whitespace-nowrap text-right tabular-nums">{totPres ? formatearCOP(totPres - totEjec) : "—"}</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-ranch-marron/50">
          {archivoPres
            ? <>El presupuesto es el mensual cargado en Archivos de contabilidad. El ejecutado son las facturas y gastos registrados en la app, sumados a su cuenta (debajo de cada cuenta, los rubros que la alimentan). Lo que no se registra aquí (p. ej. nómina o energía, si se pagan por fuera) sale por debajo; para comparar contra la contabilidad, mira <a href="/admin/presupuesto" className="underline">Presupuesto</a>. Algunas cuentas van juntas porque la app no las separa (energía y solar, comida de animales, combustible y transporte).</>
            : <>No hay presupuesto cargado para {anio}.</>}
        </p>
      </section>

      {filas.length > 0 && (
        <section className="mb-4 rounded-xl border-2 border-ranch-marron/20 bg-white p-4">
          <h2 className="mb-3 font-bold text-ranch-marron">Gasto ejecutado por grupo</h2>
          <Barras datos={filas.map((f) => ({ etiqueta: f.grupo, valor: f.ejecutado }))} />
        </section>
      )}

      <Ranking titulo="¿Dónde se consume más?" columna="Área" filas={porArea} />
      <Ranking titulo="¿Quién pide más?" columna="Pidió" filas={porSolicitante} />

      <section className="rounded-xl border-4 border-ranch-marron bg-white p-4">
        <h2 className="mb-2 font-bold text-ranch-marron">P&amp;G simplificado</h2>
        <div className="flex justify-between py-1"><span>Ingresos por entradas (ventas)</span><span className="font-semibold text-ranch-verde">{formatearCOP(ingresos)}</span></div>
        <div className="flex justify-between py-1"><span>− Gastos del mes</span><span className="font-semibold text-red-600">{formatearCOP(totalGastos)}</span></div>
        <div className="flex justify-between border-t border-ranch-marron/20 py-1 text-lg font-black text-ranch-marron"><span>Resultado</span><span>{formatearCOP(resultado)}</span></div>
      </section>
    </main>
  );
}

function Ranking({ titulo, columna, filas }: { titulo: string; columna: string; filas: FilaConsumo[] }) {
  if (filas.length === 0) return null;
  const asignadas = filas.filter((f) => f.clave !== null);
  return (
    <section className="mb-4 rounded-xl border-2 border-ranch-marron/20 bg-white p-4">
      <h2 className="mb-2 font-bold text-ranch-marron">{titulo}</h2>
      {asignadas.length > 0 && <div className="mb-3"><Barras datos={asignadas.map((f) => ({ etiqueta: f.nombre, valor: f.total }))} /></div>}
      <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
        <thead><tr className="text-left text-ranch-marron/60"><th className="py-1">{columna}</th><th className="text-right">Gastos</th><th className="text-right">Total</th><th className="text-right">%</th></tr></thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.clave ?? "sin"} className={`border-t border-ranch-marron/10 ${f.clave === null ? "text-ranch-marron/50" : ""}`}>
              <td className="py-0.5">{f.nombre}</td>
              <td className="text-right">{f.gastos}</td>
              <td className="text-right">{formatearCOP(f.total)}</td>
              <td className="text-right">{formatearNumero(f.participacion, { max: 3 })} %</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
