import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { fechaAMD, fechaBogota } from "@/lib/tiempo";
import { rangoDe } from "@/app/admin/reportes/periodo";
import FiltroPeriodo from "@/app/admin/reportes/FiltroPeriodo";
import FormularioFiltros from "@/app/admin/reportes/FormularioFiltros";
import { kardexAlimento } from "@/lib/animales/kardex";

export const dynamic = "force-dynamic";

// Kardex de alimentos: por alimento, existencia inicial, entradas (compras), salidas (lo que
// comieron los animales y mermas), ajuste por conteo físico y existencia final del período.
export default async function KardexAlimentosPage({ searchParams }: { searchParams: Promise<{ anio?: string; mes?: string; fecha?: string; alimento?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!puedeOperarGranja(s.rol) && !tieneRol(s.rol, "consulta")) return <main className="p-6">Sin acceso.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const periodo = rangoDe({ fecha: sp.fecha, anio: sp.anio, mes: sp.mes }, hoy);

  const [alimentos, movs] = await Promise.all([
    prisma.alimento.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, unidad_medida: true, equivalencia_g: true } }),
    prisma.movimientoAlimento.findMany({
      where: { fecha: { lt: periodo.fin } },
      select: { alimento_id: true, tipo: true, cantidad_base: true, fecha: true, creado_en: true, motivo: true, alimentacion_id: true },
    }),
  ]);
  const porAlimento = new Map<string, typeof movs>();
  for (const m of movs) {
    const l = porAlimento.get(m.alimento_id) ?? [];
    l.push(m);
    porAlimento.set(m.alimento_id, l);
  }
  const filas = alimentos.map((a) => ({
    a,
    k: kardexAlimento(
      (porAlimento.get(a.id) ?? []).map((m) => ({ ...m, consumo: m.alimentacion_id !== null, dia: fechaBogota(m.fecha) })),
      periodo.inicio, periodo.fin,
    ),
  })).filter((f) => f.k.inicial || f.k.entradas || f.k.salidas || f.k.ajuste || f.k.final);
  const sel = filas.find((f) => f.a.id === sp.alimento) ?? null;

  // Cantidades en la unidad de compra (bultos, pacas…) con un decimal; los kg, aparte.
  const cant = (base: number, eq: number | null) => {
    if (!base) return "—";
    const v = eq ? base / eq : base;
    return v.toLocaleString("es-CO", { maximumFractionDigits: 1 });
  };
  const kg = (base: number, eq: number | null) => (eq && base ? `${Math.round(base / 1000).toLocaleString("es-CO")} kg` : "");
  const conSigno = (base: number, eq: number | null) => (base > 0 ? `+${cant(base, eq)}` : cant(base, eq));
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams(periodo.fecha ? { fecha: periodo.fecha } : { anio: String(periodo.anio), mes: String(periodo.mes) });
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `?${p.toString()}`;
  };
  const card = "rounded-2xl border-2 border-ranch-marron/15 bg-white";
  const th = "px-2 py-2 text-right";
  const td = "whitespace-nowrap px-2 py-1.5 text-right tabular-nums";

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <h1 className="mb-1 text-3xl font-black text-ranch-marron">Kardex de alimentos</h1>
      <p className="mb-3 text-sm text-ranch-marron/60">
        Existencia inicial + entradas − salidas ± ajuste por conteo = existencia final. Las <b>entradas</b> son las compras recibidas;
        las <b>salidas</b>, lo que comieron los animales (bitácora) y las mermas; el <b>ajuste</b> es la diferencia entre el conteo físico y lo que decía el sistema.
        Toca un alimento para ver su detalle día a día.
      </p>
      <FormularioFiltros className="mb-4 flex flex-wrap gap-2 text-sm">
        <FiltroPeriodo anio={periodo.anio} mes={periodo.mes} fecha={periodo.fecha} hoy={hoy} />
        {sel && <input type="hidden" name="alimento" value={sel.a.id} />}
      </FormularioFiltros>
      <p className="mb-2 text-sm capitalize text-ranch-marron/60">{periodo.etiqueta}</p>

      <div className={`${card} mb-5 overflow-x-auto`}>
        <table className="w-full text-xs uppercase leading-tight">
          <thead>
            <tr className="border-b border-ranch-marron/15 text-left text-[11px] text-ranch-marron/50">
              <th className="px-2 py-2">Alimento</th><th className="px-2 py-2">Unidad</th>
              <th className={th}>Existencia inicial</th><th className={th}>Entradas</th><th className={th}>Salidas</th>
              <th className={th}>Ajuste por conteo</th><th className={th}>Existencia final</th>
            </tr>
          </thead>
          <tbody>
            {!filas.length && <tr><td colSpan={7} className="px-2 py-6 text-center normal-case text-ranch-marron/50">Sin movimientos de alimento.</td></tr>}
            {filas.map(({ a, k }) => (
              <tr key={a.id} className={`border-b border-ranch-marron/10 ${sel?.a.id === a.id ? "bg-ranch-dorado/15" : ""}`}>
                <td className="whitespace-nowrap px-2 py-1.5"><Link href={qs({ alimento: a.id })} className="font-bold text-ranch-marron hover:underline">{a.nombre}</Link></td>
                <td className="px-2 py-1.5 text-ranch-marron/60">{a.unidad_medida}</td>
                <td className={td}>{cant(k.inicial, a.equivalencia_g)}</td>
                <td className={`${td} text-ranch-verde`}>{k.entradas ? `+${cant(k.entradas, a.equivalencia_g)}` : "—"}</td>
                <td className={`${td} text-red-700`}>{k.salidas ? `−${cant(k.salidas, a.equivalencia_g)}` : "—"}</td>
                <td className={`${td} ${k.ajuste < 0 ? "text-red-700" : "text-ranch-marron/70"}`}>{conSigno(k.ajuste, a.equivalencia_g)}</td>
                <td className={`${td} font-bold ${k.final < 0 ? "text-red-700" : "text-ranch-marron"}`}>
                  {cant(k.final, a.equivalencia_g)}
                  <span className="block text-[10px] font-normal normal-case text-ranch-marron/45">{kg(k.final, a.equivalencia_g)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {sel && (
        <section className={`${card} p-4`}>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-bold text-ranch-marron">{sel.a.nombre} — detalle en {sel.a.unidad_medida}s</h2>
            <Link href={qs({})} className="text-xs text-ranch-marron/60 underline">Cerrar detalle</Link>
          </div>
          <table className="w-full text-xs uppercase leading-tight">
            <thead>
              <tr className="border-b border-ranch-marron/15 text-left text-[11px] text-ranch-marron/50">
                <th className="px-2 py-2">Día</th><th className="px-2 py-2">Concepto</th>
                <th className={th}>Entrada</th><th className={th}>Salida</th><th className={th}>Ajuste</th><th className={th}>Saldo</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-ranch-marron/10 font-semibold">
                <td className="px-2 py-1.5" colSpan={5}>Existencia inicial</td>
                <td className={td}>{cant(sel.k.inicial, sel.a.equivalencia_g)}</td>
              </tr>
              {sel.k.lineas.map((l, i) => (
                <tr key={i} className="border-b border-ranch-marron/10">
                  <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{fechaAMD(l.dia)}</td>
                  <td className="px-2 py-1.5">{l.concepto}</td>
                  <td className={`${td} text-ranch-verde`}>{l.entrada ? `+${cant(l.entrada, sel.a.equivalencia_g)}` : ""}</td>
                  <td className={`${td} text-red-700`}>{l.salida ? `−${cant(l.salida, sel.a.equivalencia_g)}` : ""}</td>
                  <td className={`${td} ${l.ajuste < 0 ? "text-red-700" : ""}`}>{l.ajuste ? conSigno(l.ajuste, sel.a.equivalencia_g) : ""}</td>
                  <td className={`${td} ${l.saldo < 0 ? "text-red-700" : ""}`}>{cant(l.saldo, sel.a.equivalencia_g) === "—" ? "0" : cant(l.saldo, sel.a.equivalencia_g)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-ranch-marron/20 font-bold text-ranch-marron">
                <td className="px-2 py-1.5" colSpan={2}>Existencia final</td>
                <td className={td}>{sel.k.entradas ? `+${cant(sel.k.entradas, sel.a.equivalencia_g)}` : ""}</td>
                <td className={td}>{sel.k.salidas ? `−${cant(sel.k.salidas, sel.a.equivalencia_g)}` : ""}</td>
                <td className={td}>{sel.k.ajuste ? conSigno(sel.k.ajuste, sel.a.equivalencia_g) : ""}</td>
                <td className={td}>{cant(sel.k.final, sel.a.equivalencia_g)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-ranch-marron/50">
            Una compra cuenta desde la fecha con que se registra. Si el alimento llega antes que la factura, regístrala con la fecha en que llegó;
            si no, los días entre la llegada y la factura el sistema muestra menos de lo que hay.
          </p>
        </section>
      )}
    </main>
  );
}
