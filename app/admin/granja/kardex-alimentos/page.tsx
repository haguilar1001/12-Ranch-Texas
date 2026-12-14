import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { fechaAMD, fechaBogota, horaBogota } from "@/lib/tiempo";
import { rangoDe } from "@/app/admin/reportes/periodo";
import FiltroPeriodo from "@/app/admin/reportes/FiltroPeriodo";
import FormularioFiltros from "@/app/admin/reportes/FormularioFiltros";
import { kardexAlimento, type LineaKardex } from "@/lib/animales/kardex";
import BotonPdf from "./BotonPdf";

export const dynamic = "force-dynamic";

// Kardex de alimentos: arriba el resumen (existencia inicial, entradas, salidas, ajuste por
// conteo y existencia final del período) y debajo, alimento por alimento, CADA movimiento con
// su fecha y hora, a qué animal o grupo fue, quién lo registró y el saldo después.
export default async function KardexAlimentosPage({ searchParams }: { searchParams: Promise<{ anio?: string; mes?: string; fecha?: string; alimento?: string; todos?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!puedeOperarGranja(s.rol) && !tieneRol(s.rol, "consulta")) return <main className="p-6">Sin acceso.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const periodo = rangoDe({ fecha: sp.fecha, anio: sp.anio, mes: sp.mes }, hoy);
  const todos = sp.todos === "1";

  const [alimentos, previos, delPeriodo, usuarios] = await Promise.all([
    prisma.alimento.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, unidad_medida: true, equivalencia_g: true } }),
    // Antes del período solo hace falta para la existencia inicial.
    prisma.movimientoAlimento.findMany({
      where: { fecha: { lt: periodo.inicio } },
      select: { alimento_id: true, tipo: true, cantidad_base: true, fecha: true, creado_en: true },
    }),
    prisma.movimientoAlimento.findMany({
      where: { fecha: { gte: periodo.inicio, lt: periodo.fin } },
      select: {
        alimento_id: true, tipo: true, cantidad_base: true, fecha: true, creado_en: true, motivo: true, alimentacion_id: true, creado_por: true,
        alimentacion: { select: { automatico: true, franja: true, animal: { select: { nombre: true } }, categoria: { select: { nombre: true } }, recinto: { select: { nombre: true } } } },
        compra: { select: { numero_factura: true, proveedor: { select: { nombre: true } } } },
      },
    }),
    prisma.usuario.findMany({ select: { id: true, nombre: true } }),
  ]);
  const nombreDe = new Map(usuarios.map((u) => [u.id, u.nombre]));

  type Mov = Parameters<typeof kardexAlimento>[0][number];
  const porAlimento = new Map<string, Mov[]>();
  const agregar = (id: string, m: Mov) => {
    const l = porAlimento.get(id) ?? [];
    l.push(m);
    porAlimento.set(id, l);
  };
  for (const m of previos) agregar(m.alimento_id, { ...m, dia: fechaBogota(m.fecha) });
  for (const m of delPeriodo) {
    const a = m.alimentacion;
    const detalle = a
      ? [a.animal?.nombre ?? a.categoria?.nombre, a.recinto?.nombre, a.franja ? `ración de ${a.franja}` : null].filter(Boolean).join(" · ")
      : m.compra
        ? [m.compra.numero_factura ? `FACTURA ${m.compra.numero_factura}` : null, m.compra.proveedor?.nombre].filter(Boolean).join(" · ") || m.motivo
        : m.motivo;
    agregar(m.alimento_id, {
      tipo: m.tipo, cantidad_base: m.cantidad_base, fecha: m.fecha, creado_en: m.creado_en, consumo: m.alimentacion_id !== null,
      motivo: m.compra ? "Compra" : m.motivo, dia: fechaBogota(m.fecha), detalle: detalle || null,
      quien: a?.automatico ? "Automático" : (m.creado_por ? nombreDe.get(m.creado_por) ?? null : null),
    });
  }
  const filas = alimentos.map((a) => ({ a, k: kardexAlimento(porAlimento.get(a.id) ?? [], periodo.inicio, periodo.fin) }))
    .filter((f) => f.k.inicial || f.k.lineas.length || f.k.final);
  const sel = sp.alimento ?? null;

  // Resumen: en la unidad de compra con un decimal. Detalle: hasta dos decimales y los kg debajo,
  // porque una ración suele ser una fracción pequeña de un bulto o de una paca.
  const num = (v: number, dec: number) => v.toLocaleString("es-CO", { maximumFractionDigits: dec });
  const cant = (base: number, eq: number | null, dec = 1) => (base ? num(eq ? base / eq : base, dec) : "—");
  const kg = (base: number, eq: number | null) => (eq && base ? `${num(Math.abs(base) / 1000, 1)} kg` : "");
  const conSigno = (base: number, eq: number | null, dec = 1) => (base > 0 ? `+${cant(base, eq, dec)}` : cant(base, eq, dec));
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams(periodo.fecha ? { fecha: periodo.fecha } : { anio: String(periodo.anio), mes: String(periodo.mes) });
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `?${p.toString()}`;
  };
  const movimiento = (l: LineaKardex) =>
    l.tipo === "ajuste" ? "Conteo físico" : l.concepto === "Consumo de los animales" ? "Consumo" : l.concepto === "Compra" ? "Compra" : l.tipo === "entrada" ? "Entrada" : "Salida";
  const detalleDe = (l: LineaKardex) => l.detalle ?? (["Conteo físico", "Entrada", "Salida", "Compra", "Consumo de los animales"].includes(l.concepto) ? "" : l.concepto);
  const card = "rounded-2xl border-2 border-ranch-marron/15 bg-white";
  const th = "px-2 py-2 text-right";
  const td = "whitespace-nowrap px-2 py-1.5 text-right tabular-nums";

  return (
    <main className="mx-auto max-w-7xl p-4 sm:p-6 print:max-w-none print:p-0">
      {/* PDF: hoja carta horizontal; con un solo alimento (body[data-kardex-solo]) se oculta lo demás. */}
      <style>{`@media print {
        @page { size: letter landscape; margin: 10mm }
        body { background: white !important }
        tr, td, th { break-inside: avoid }
        thead { display: table-header-group }
        details[data-kardex] { break-inside: auto; border: 0 !important; margin-top: 6mm }
        details[data-kardex] > summary { list-style: none }
        details[data-kardex] > summary::-webkit-details-marker { display: none }
        details[data-kardex]:not([open]) { display: none }
        body[data-kardex-solo] .kardex-resumen { display: none }
        body[data-kardex-solo] details[data-kardex]:not([data-pdf-sel]) { display: none }
      }`}</style>
      <div className="mb-3 hidden text-xs text-ranch-marron/70 print:block">
        <b>Parque Ranch Texas</b> · Kardex de alimentos · <span className="capitalize">{periodo.etiqueta}</span> · generado {fechaAMD(hoy)} {horaBogota()}
      </div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Kardex de alimentos</h1>
        <div className="print:hidden"><BotonPdf etiqueta="📄 Exportar todo a PDF" /></div>
      </div>
      <p className="mb-3 text-sm text-ranch-marron/60 print:hidden">
        Existencia inicial + entradas − salidas ± ajuste por conteo = existencia final. Las <b>entradas</b> son las compras recibidas;
        las <b>salidas</b>, lo que comieron los animales (bitácora) y las mermas; el <b>ajuste</b> es la diferencia entre el conteo físico y lo que decía el sistema.
        Debajo, el detalle de cada alimento con cada movimiento.
      </p>
      <FormularioFiltros className="mb-4 flex flex-wrap gap-2 text-sm print:hidden">
        <FiltroPeriodo anio={periodo.anio} mes={periodo.mes} fecha={periodo.fecha} hoy={hoy} />
        {todos && <input type="hidden" name="todos" value="1" />}
      </FormularioFiltros>
      <p className="mb-2 text-sm capitalize text-ranch-marron/60 print:hidden">{periodo.etiqueta}</p>
      <p className="mb-3 text-xs text-ranch-marron/50 print:hidden">Para el PDF, en la ventana de impresión elige <b>Guardar como PDF</b> como destino. Sale en hoja horizontal.</p>

      <div className={`${card} kardex-resumen mb-5 overflow-x-auto print:rounded-none print:border-0`}>
        <table className="w-full text-xs uppercase leading-tight">
          <thead>
            <tr className="border-b border-ranch-marron/15 text-left text-[11px] text-ranch-marron/50">
              <th className="px-2 py-2">Alimento</th><th className="px-2 py-2">Unidad</th>
              <th className={th}>Existencia inicial</th><th className={th}>Entradas</th><th className={th}>Salidas</th>
              <th className={th}>Ajuste por conteo</th><th className={th}>Existencia final</th><th className={th}>Movimientos</th>
            </tr>
          </thead>
          <tbody>
            {!filas.length && <tr><td colSpan={8} className="px-2 py-6 text-center normal-case text-ranch-marron/50">Sin movimientos de alimento.</td></tr>}
            {filas.map(({ a, k }) => (
              <tr key={a.id} className="border-b border-ranch-marron/10">
                <td className="whitespace-nowrap px-2 py-1.5"><Link href={`${qs({ alimento: a.id })}#al-${a.id}`} className="font-bold text-ranch-marron hover:underline">{a.nombre}</Link></td>
                <td className="px-2 py-1.5 text-ranch-marron/60">{a.unidad_medida}</td>
                <td className={td}>{cant(k.inicial, a.equivalencia_g)}</td>
                <td className={`${td} text-ranch-verde`}>{k.entradas ? `+${cant(k.entradas, a.equivalencia_g)}` : "—"}</td>
                <td className={`${td} text-red-700`}>{k.salidas ? `−${cant(k.salidas, a.equivalencia_g)}` : "—"}</td>
                <td className={`${td} ${k.ajuste < 0 ? "text-red-700" : "text-ranch-marron/70"}`}>{conSigno(k.ajuste, a.equivalencia_g)}</td>
                <td className={`${td} font-bold ${k.final < 0 ? "text-red-700" : "text-ranch-marron"}`}>
                  {cant(k.final, a.equivalencia_g)}
                  <span className="block text-[10px] font-normal normal-case text-ranch-marron/45">{kg(k.final, a.equivalencia_g)}</span>
                </td>
                <td className={`${td} text-ranch-marron/60`}>{k.lineas.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {filas.length > 0 && (
        <div className="kardex-resumen mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold text-ranch-marron">Detalle por alimento</h2>
          <Link href={qs(todos ? {} : { todos: "1" })} className="text-xs text-ranch-marron/70 underline print:hidden">{todos ? "Cerrar todos" : "Abrir todos"}</Link>
        </div>
      )}
      <div className="space-y-3">
        {filas.map(({ a, k }) => (
          <details key={a.id} id={`al-${a.id}`} data-kardex={a.id} open={todos || sel === a.id} className={`${card} scroll-mt-20`}>
            <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 px-4 py-3">
              <span className="font-bold text-ranch-marron">{a.nombre} <span className="text-xs font-normal text-ranch-marron/50">· en {a.unidad_medida}s · {k.lineas.length} movimientos</span></span>
              <span className="flex items-center gap-3 text-xs tabular-nums text-ranch-marron/70">
                <span>Inicial {cant(k.inicial, a.equivalencia_g)} → final <b className={k.final < 0 ? "text-red-700" : "text-ranch-marron"}>{cant(k.final, a.equivalencia_g)}</b></span>
                <span className="print:hidden"><BotonPdf alimentoId={a.id} etiqueta="📄 PDF" className="rounded border border-ranch-marron/30 px-2 py-0.5 font-semibold text-ranch-marron hover:bg-ranch-crema" /></span>
              </span>
            </summary>
            <div className="overflow-x-auto px-2 pb-3">
              <table className="w-full text-xs uppercase leading-tight">
                <thead>
                  <tr className="border-b border-ranch-marron/15 text-left text-[11px] text-ranch-marron/50">
                    <th className="px-2 py-2">Fecha</th><th className="px-2 py-2">Hora</th><th className="px-2 py-2">Movimiento</th><th className="px-2 py-2">Detalle</th>
                    <th className={th}>Entrada</th><th className={th}>Salida</th><th className={th}>Ajuste</th><th className={th}>Saldo</th><th className="px-2 py-2">Registró</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-ranch-marron/10 font-semibold">
                    <td className="px-2 py-1.5" colSpan={7}>Existencia inicial</td>
                    <td className={td}>{cant(k.inicial, a.equivalencia_g, 2)}</td><td />
                  </tr>
                  {k.lineas.map((l, i) => (
                    <tr key={i} className={`border-b border-ranch-marron/10 align-top ${l.tipo === "ajuste" ? "bg-amber-50/70" : l.tipo === "entrada" ? "bg-emerald-50/50" : ""}`}>
                      <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{fechaAMD(l.dia)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{horaBogota(l.fecha)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 font-semibold">{movimiento(l)}</td>
                      <td className="px-2 py-1.5">{detalleDe(l)}</td>
                      <td className={`${td} text-ranch-verde`}>{l.entrada ? <>+{cant(l.entrada, a.equivalencia_g, 2)}<span className="block text-[10px] normal-case text-ranch-marron/45">{kg(l.entrada, a.equivalencia_g)}</span></> : ""}</td>
                      <td className={`${td} text-red-700`}>{l.salida ? <>−{cant(l.salida, a.equivalencia_g, 2)}<span className="block text-[10px] normal-case text-ranch-marron/45">{kg(l.salida, a.equivalencia_g)}</span></> : ""}</td>
                      <td className={`${td} ${l.ajuste < 0 ? "text-red-700" : ""}`}>{l.ajuste ? conSigno(l.ajuste, a.equivalencia_g, 2) : ""}</td>
                      <td className={`${td} font-semibold ${l.saldo < 0 ? "text-red-700" : ""}`}>{l.saldo ? cant(l.saldo, a.equivalencia_g, 2) : "0"}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-ranch-marron/60">{l.quien ?? "—"}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-ranch-marron/20 font-bold text-ranch-marron">
                    <td className="px-2 py-1.5" colSpan={4}>Existencia final</td>
                    <td className={td}>{k.entradas ? `+${cant(k.entradas, a.equivalencia_g, 2)}` : ""}</td>
                    <td className={td}>{k.salidas ? `−${cant(k.salidas, a.equivalencia_g, 2)}` : ""}</td>
                    <td className={td}>{k.ajuste ? conSigno(k.ajuste, a.equivalencia_g, 2) : ""}</td>
                    <td className={td}>{cant(k.final, a.equivalencia_g, 2)}</td><td />
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        ))}
      </div>
      {filas.length > 0 && (
        <p className="mt-3 text-xs text-ranch-marron/50 print:hidden">
          Una compra cuenta desde la fecha con que se registra. Si el alimento llega antes que la factura, regístrala con la fecha en que llegó;
          si no, los días entre la llegada y la factura el sistema muestra menos de lo que hay.
        </p>
      )}
    </main>
  );
}
