import Link from "next/link";
import type { ReactNode } from "react";
import { fechaAMD, fechaHoraAMD, horaBogota } from "@/lib/tiempo";
import type { Periodo } from "@/app/admin/reportes/periodo";
import FiltroPeriodo from "@/app/admin/reportes/FiltroPeriodo";
import FormularioFiltros from "@/app/admin/reportes/FormularioFiltros";
import type { LineaKardex, ResumenKardex } from "@/lib/animales/kardex";
import BotonPdf from "./BotonPdf";
import { formatearNumero } from "@/lib/dinero/numero";

// Pantalla de kardex compartida (alimentos e insumos): resumen del período arriba y, debajo,
// cada artículo con TODOS sus movimientos (fecha, hora, detalle, saldo, quién), con PDF de todo
// o de un solo artículo. Server component: recibe el kardex ya calculado.

export interface ItemKardex {
  id: string;
  nombre: string;
  /** Unidad en que se muestra (bulto, paca, litro, frasco…). */
  unidad: string;
  /** Texto pequeño junto al nombre (p. ej. la categoría del insumo). */
  sub?: string | null;
  k: ResumenKardex;
  /** Las cantidades del kardex se dividen por esto para mostrarlas en `unidad` (null = tal cual). */
  factor: number | null;
  /** Mostrar los kg debajo (cantidades en gramos). */
  conKg?: boolean;
}

export default function KardexVista({
  titulo, singular, descripcion, periodo, hoy, items, todos, sel, qs, decResumen = 1, decDetalle = 2, movimiento, detalle, pie, soloDia = false,
}: {
  /** Los movimientos se registran por día (sin hora real): en vez de la hora se muestra cuándo se registró. */
  soloDia?: boolean;
  titulo: string;
  /** "alimento" / "insumo": para los textos. */
  singular: string;
  descripcion: ReactNode;
  periodo: Periodo;
  hoy: string;
  items: ItemKardex[];
  todos: boolean;
  sel: string | null;
  qs: (extra: Record<string, string>) => string;
  decResumen?: number;
  decDetalle?: number;
  movimiento: (l: LineaKardex) => string;
  detalle: (l: LineaKardex) => string;
  pie?: ReactNode;
}) {
  const num = (v: number, dec: number) => formatearNumero(v, { max: dec });
  const cant = (v: number, it: ItemKardex, dec: number) => (Math.abs(v) < 1e-9 ? "—" : num(it.factor ? v / it.factor : v, dec));
  const kg = (v: number, it: ItemKardex) => (it.conKg && v ? `${num(Math.abs(v) / 1000, 1)} kg` : "");
  // Saldo con decimales fijos (41,80 y no 41,8) para que la columna quede alineada.
  const fijo = (v: number, it: ItemKardex, dec: number) => formatearNumero(it.factor ? v / it.factor : v, { max: dec, min: dec });
  const conSigno = (v: number, it: ItemKardex, dec: number) => (v > 0 ? `+${cant(v, it, dec)}` : cant(v, it, dec));
  const conPeso = items.some((it) => it.conKg);
  const periodoArchivo = periodo.fecha ?? periodo.etiqueta;
  const card = "rounded-2xl border-2 border-ranch-marron/15 bg-white";
  const th = "whitespace-nowrap px-2 py-1 text-right";
  const td = "whitespace-nowrap px-2 py-0.5 text-right tabular-nums";

  return (
    <main className="mx-auto max-w-7xl p-4 sm:p-6 print:max-w-none print:px-[6mm] print:py-0">
      {/* PDF: hoja carta horizontal; con un solo artículo (body[data-kardex-solo]) se oculta lo demás. */}
      <style>{`@media print {
        @page { size: letter landscape; margin: 12mm 12mm }
        body { background: white !important }
        tr, td, th { break-inside: avoid }
        thead { display: table-header-group }
        details[data-kardex] { break-inside: auto; border: 0 !important; margin-top: 6mm }
        details[data-kardex] > summary { list-style: none }
        details[data-kardex] > summary::-webkit-details-marker { display: none }
        details[data-kardex]:not([open]) { display: none }
        body[data-kardex-solo] .kardex-resumen { display: none }
        body[data-kardex-solo] details[data-kardex]:not([data-pdf-sel]) { display: none }
        /* Cada artículo en su hoja cuando se exporta todo. */
        body:not([data-kardex-solo]) details[data-kardex] { break-before: page }
        * { -webkit-print-color-adjust: exact; print-color-adjust: exact }
        table.kardex-tabla { border-collapse: collapse; width: 100% }
        table.kardex-tabla th, table.kardex-tabla td { border: 1px solid #c9b8a3 !important; padding: 3px 6px !important }
        table.kardex-tabla thead th { background: #efe6d6 !important; color: #4a2c17 !important }
        table.kardex-tabla tr.kardex-total td { background: #f6f0e6 !important }
        details[data-kardex] > summary { background: #4a2c17 !important; color: #fff !important; border-radius: 4px; padding: 6px 10px !important; margin-bottom: 4px }
        details[data-kardex] > summary * { color: #fff !important }
        details[data-kardex] > div { padding: 0 !important }
      }`}</style>
      {/* Encabezado del PDF (solo en papel). */}
      <div className="mb-3 hidden items-center gap-4 border-b-2 border-ranch-marron pb-2 print:flex">
        <img src="/logo.png" alt="Ranch Texas" className="h-14 w-auto" />
        <div className="flex-1">
          <p className="text-xl font-black leading-tight text-ranch-marron">{titulo}</p>
          <p className="text-sm capitalize text-ranch-marron/80">{periodo.etiqueta}</p>
        </div>
        <div className="text-right text-xs leading-snug text-ranch-marron/80">
          <p className="font-bold text-ranch-marron">Parque Ranch Texas</p>
          <p>Baranoa, Atlántico</p>
          <p>Generado {fechaAMD(hoy)} {horaBogota()}</p>
        </div>
      </div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <h1 className="text-3xl font-black text-ranch-marron">{titulo}</h1>
        <div className="print:hidden"><BotonPdf nombreArchivo={`${titulo} ${periodoArchivo}`} etiqueta="📄 Exportar todo a PDF" /></div>
      </div>
      <p className="mb-3 text-sm text-ranch-marron/60 print:hidden">{descripcion}</p>
      <FormularioFiltros className="mb-4 flex flex-wrap gap-2 text-sm print:hidden">
        <FiltroPeriodo anio={periodo.anio} mes={periodo.mes} fecha={periodo.fecha} hoy={hoy} />
        {todos && <input type="hidden" name="todos" value="1" />}
      </FormularioFiltros>
      <p className="mb-2 text-sm capitalize text-ranch-marron/60 print:hidden">{periodo.etiqueta}</p>
      <p className="mb-3 text-xs text-ranch-marron/50 print:hidden">Para el PDF, en la ventana de impresión elige <b>Guardar como PDF</b> como destino. Sale en hoja horizontal.</p>

      <div className={`${card} kardex-resumen mb-5 overflow-x-auto print:rounded-none print:border-0`}>
        <table className="kardex-tabla w-full text-xs uppercase leading-tight">
          <thead>
            <tr className="border-b border-ranch-marron/15 text-left text-[11px] text-ranch-marron/50">
              <th className="whitespace-nowrap px-2 py-1">{singular}</th><th className="px-2 py-1">Unidad</th>
              <th className={th}>Existencia inicial</th><th className={th}>Entradas</th><th className={th}>Salidas</th>
              <th className={th}>Ajuste por conteo</th><th className={th}>Existencia final</th>{conPeso && <th className={th}>Peso</th>}<th className={th}>Movimientos</th>
            </tr>
          </thead>
          <tbody>
            {!items.length && <tr><td colSpan={conPeso ? 9 : 8} className="px-2 py-6 text-center normal-case text-ranch-marron/50">Sin movimientos en el período.</td></tr>}
            {items.map((it) => (
              <tr key={it.id} className="border-b border-ranch-marron/10">
                <td className="whitespace-nowrap px-2 py-0.5">
                  <Link href={`${qs({ item: it.id })}#k-${it.id}`} className="font-bold text-ranch-marron hover:underline">{it.nombre}</Link>
                  {it.sub && <span className="ml-1 text-[10px] text-ranch-marron/45">{it.sub}</span>}
                </td>
                <td className="px-2 py-0.5 text-ranch-marron/60">{it.unidad}</td>
                <td className={td}>{cant(it.k.inicial, it, decResumen)}</td>
                <td className={`${td} text-ranch-verde`}>{it.k.entradas ? `+${cant(it.k.entradas, it, decResumen)}` : "—"}</td>
                <td className={`${td} text-red-700`}>{it.k.salidas ? `−${cant(it.k.salidas, it, decResumen)}` : "—"}</td>
                <td className={`${td} ${it.k.ajuste < 0 ? "text-red-700" : "text-ranch-marron/70"}`}>{conSigno(it.k.ajuste, it, decResumen)}</td>
                <td className={`${td} font-bold ${it.k.final < 0 ? "text-red-700" : "text-ranch-marron"}`}>{cant(it.k.final, it, decResumen)}</td>
                {conPeso && <td className={`${td} text-ranch-marron/50 normal-case`}>{it.conKg && it.k.final ? kg(it.k.final, it) : "—"}</td>}
                <td className={`${td} text-ranch-marron/60`}>{it.k.lineas.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {items.length > 0 && (
        <div className="kardex-resumen mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold text-ranch-marron">Detalle por {singular}</h2>
          <Link href={qs(todos ? {} : { todos: "1" })} className="text-xs text-ranch-marron/70 underline print:hidden">{todos ? "Cerrar todos" : "Abrir todos"}</Link>
        </div>
      )}
      <div className="space-y-3">
        {items.map((it) => (
          <details key={it.id} id={`k-${it.id}`} data-kardex={it.id} open={todos || sel === it.id} className={`${card} scroll-mt-20`}>
            <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 px-4 py-3">
              <span className="font-bold text-ranch-marron">
                {it.nombre} <span className="text-xs font-normal text-ranch-marron/50">· {it.sub ? `${it.sub} · ` : ""}en {it.unidad} · {it.k.lineas.length} movimientos · <span className="capitalize">{periodo.etiqueta}</span></span>
              </span>
              <span className="flex items-center gap-3 text-xs tabular-nums text-ranch-marron/70">
                <span>Inicial {cant(it.k.inicial, it, decResumen)} → final <b className={it.k.final < 0 ? "text-red-700" : "text-ranch-marron"}>{cant(it.k.final, it, decResumen)}</b></span>
                <span className="print:hidden">
                  <BotonPdf itemId={it.id} nombreArchivo={`${it.nombre} ${periodoArchivo}`} etiqueta="📄 PDF" className="rounded border border-ranch-marron/30 px-2 py-0.5 font-semibold text-ranch-marron hover:bg-ranch-crema" />
                </span>
              </span>
            </summary>
            <div className="overflow-x-auto px-2 pb-3">
              <table className="kardex-tabla w-full text-xs uppercase leading-tight">
                <thead>
                  <tr className="border-b border-ranch-marron/15 text-left text-[11px] text-ranch-marron/50">
                    <th className="whitespace-nowrap px-2 py-1">Fecha</th><th className="whitespace-nowrap px-2 py-1">{soloDia ? "Registrado" : "Hora"}</th><th className="whitespace-nowrap px-2 py-1">Concepto</th><th className="whitespace-nowrap px-2 py-1">Detalle</th>
                    <th className="whitespace-nowrap px-2 py-1">Movimiento</th><th className={th}>Cantidad</th>{it.conKg && <th className={th}>Peso</th>}<th className={th}>Saldo</th><th className="whitespace-nowrap px-2 py-1">Registró</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-ranch-marron/10 font-semibold">
                    <td className="px-2 py-0.5" colSpan={it.conKg ? 7 : 6}>Existencia inicial</td>
                    <td className={td}>{Math.abs(it.k.inicial) < 1e-9 ? "—" : fijo(it.k.inicial, it, decDetalle)}</td><td />
                  </tr>
                  {it.k.lineas.map((l, i) => {
                    // Una sola columna de cantidad con su signo; el tipo va en "Movimiento".
                    const v = l.tipo === "entrada" ? l.entrada : l.tipo === "salida" ? -l.salida : l.ajuste;
                    const color = l.tipo === "entrada" ? "text-ranch-verde" : v < 0 ? "text-red-700" : "text-ranch-marron";
                    return (
                      <tr key={i} className={`border-b border-ranch-marron/10 align-top ${l.tipo === "ajuste" ? "bg-amber-50/70" : l.tipo === "entrada" ? "bg-emerald-50/50" : ""}`}>
                        <td className="whitespace-nowrap px-2 py-0.5 tabular-nums">{fechaAMD(l.dia)}</td>
                        <td className="whitespace-nowrap px-2 py-0.5 tabular-nums">{soloDia ? (l.creado_en ? fechaHoraAMD(l.creado_en) : "—") : horaBogota(l.fecha)}</td>
                        <td className="whitespace-nowrap px-2 py-0.5">{movimiento(l)}</td>
                        <td className="max-w-[28rem] truncate whitespace-nowrap px-2 py-0.5" title={detalle(l) || undefined}>{detalle(l)}</td>
                        <td className={`whitespace-nowrap px-2 py-0.5 font-semibold ${color}`}>{l.tipo === "entrada" ? "Entrada" : l.tipo === "salida" ? "Salida" : "Ajuste"}</td>
                        <td className={`${td} ${color}`}>{v ? <>{v > 0 ? "+" : "−"}{cant(Math.abs(v), it, decDetalle)}</> : "0"}</td>
                        {it.conKg && <td className={`${td} normal-case text-ranch-marron/50`}>{v ? kg(v, it) : ""}</td>}
                        <td className={`${td} font-semibold ${l.saldo < 0 ? "text-red-700" : ""}`}>{fijo(Math.abs(l.saldo) < 1e-9 ? 0 : l.saldo, it, decDetalle)}</td>
                        <td className="whitespace-nowrap px-2 py-0.5 text-ranch-marron/60">{l.quien ?? "—"}</td>
                      </tr>
                    );
                  })}
                  {([["Total entradas", it.k.entradas, "Entrada"], ["Total salidas", -it.k.salidas, "Salida"], ["Total ajuste por conteo", it.k.ajuste, "Ajuste"]] as const)
                    .filter(([, v]) => Math.abs(v) > 1e-9)
                    .map(([t, v, m]) => (
                      <tr key={t} className="kardex-total border-t border-ranch-marron/20 font-semibold text-ranch-marron">
                        <td className="px-2 py-0.5" colSpan={4}>{t}</td>
                        <td className="px-2 py-0.5">{m}</td>
                        <td className={`${td} ${v < 0 ? "text-red-700" : m === "Entrada" ? "text-ranch-verde" : ""}`}>{v > 0 ? "+" : "−"}{cant(Math.abs(v), it, decDetalle)}</td>
                        {it.conKg && <td className={`${td} normal-case font-normal text-ranch-marron/50`}>{kg(v, it)}</td>}
                        <td /><td />
                      </tr>
                    ))}
                  <tr className="kardex-total border-t-2 border-ranch-marron/20 font-bold text-ranch-marron">
                    <td className="px-2 py-0.5" colSpan={it.conKg ? 7 : 6}>Existencia final</td>
                    <td className={td}>{fijo(Math.abs(it.k.final) < 1e-9 ? 0 : it.k.final, it, decDetalle)}</td><td />
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        ))}
      </div>
      {pie && <p className="mt-3 text-xs text-ranch-marron/50 print:hidden">{pie}</p>}
    </main>
  );
}
