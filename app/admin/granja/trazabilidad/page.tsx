import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, puedeOperarGranja } from "@/lib/auth/sesion";
import { fechaBogota, fechaSemanaAMD } from "@/lib/tiempo";
import { formatearCOP } from "@/lib/dinero/cop";
import { formatearCantidad } from "@/lib/granja/insumos";
import { trazabilidad, esHuevos, huevosDe, ETIQUETA_MOV_PRODUCTO, type TipoMovProducto } from "@/lib/granja/produccion";
import { formatearNumero } from "@/lib/dinero/numero";

export const dynamic = "force-dynamic";

// Trazabilidad de un producto de la granja (huevos, queso, suero): de dónde salió y a dónde fue
// cada unidad en un período — producción, ventas, donaciones, consumo, pérdidas, conteos y saldo.
export default async function TrazabilidadPage({ searchParams }: { searchParams: Promise<{ producto?: string; desde?: string; hasta?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!puedeOperarGranja(s.rol)) return <main className="p-6">Sin acceso.</main>;
  const hoy = fechaBogota();
  const q = await searchParams;
  const fecha = (t?: string) => (t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null);
  const desde = fecha(q.desde) ?? `${hoy.slice(0, 7)}-01`;
  const hasta = fecha(q.hasta) ?? hoy;

  const productos = await prisma.productoGranja.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } });
  const prod = productos.find((x) => x.id === q.producto) ?? productos.find((x) => x.nombre === "HUEVOS") ?? productos[0];
  if (!prod) return <main className="p-6">No hay productos de granja.</main>;
  const huevos = esHuevos(prod);

  const movs = await prisma.movimientoProducto.findMany({
    where: { producto_id: prod.id },
    orderBy: [{ fecha: "asc" }, { creado_en: "asc" }],
    include: { empleado: { select: { nombre: true } } },
  });
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const t = trazabilidad(movs.map((m) => ({ tipo: m.tipo as TipoMovProducto, cantidad: Number(m.cantidad), fecha: iso(m.fecha), creado_en: m.creado_en.toISOString(), anulado: m.anulado })), desde, hasta);
  const delPeriodo = movs.filter((m) => !m.anulado && iso(m.fecha) >= desde && iso(m.fecha) <= hasta);
  const salidas = delPeriodo.filter((m) => m.tipo !== "produccion");
  const valorVentas = delPeriodo.filter((m) => m.tipo === "venta").reduce((a, m) => a + (m.valor ?? 0), 0);
  // Donaciones por trabajador.
  const porTrabajador = new Map<string, number>();
  for (const m of delPeriodo.filter((x) => x.tipo === "donacion")) {
    const k = m.empleado?.nombre ?? "SIN NOMBRE";
    porTrabajador.set(k, (porTrabajador.get(k) ?? 0) + Number(m.cantidad));
  }

  // Los huevos se ven en UNIDADES (huevos); internamente se llevan en anaqueles de 30.
  const cant = (n: number) => (huevos ? formatearNumero(huevosDe(prod, n), { max: 3 }) : formatearCantidad(n));
  const unidadVista = huevos ? "huevos" : prod.unidad;
  const q2 = (n: number) => (n ? cant(n) : "—");
  const card = "rounded-2xl border-2 border-ranch-marron/15 bg-white";
  const input = "rounded-lg border border-ranch-marron/30 px-3 py-2 text-sm";
  const fechaCorta = (f: string) => fechaSemanaAMD(f);
  const kpis: [string, number, string?][] = [
    ["Saldo al inicio", t.inicial],
    ["Producido", t.totales.produccion],
    ["Vendido", t.totales.venta, `${t.pct.venta}% · ${formatearCOP(valorVentas)}`],
    ["Donado / cortesías", t.totales.donacion, `${t.pct.donacion}%`],
    ["Consumo interno", t.totales.consumo_interno, `${t.pct.consumo_interno}%`],
    ["Pérdidas", t.totales.perdida, `${t.pct.perdida}%`],
    ["Diferencia de conteo", t.totales.ajuste, t.totales.ajuste < 0 ? `faltante: ${t.pct.faltante}% de lo producido` : t.totales.ajuste > 0 ? "sobrante" : "sin conteos"],
    ["Saldo al final", t.final],
  ];

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <h1 className="text-3xl font-black text-ranch-marron">Trazabilidad de {prod.nombre.toLowerCase()}</h1>
      <p className="mb-4 text-sm text-ranch-marron/60">
        De dónde salió y a dónde fue cada {huevos ? "huevo" : prod.unidad} en el período: lo producido entra; ventas, donaciones, consumo y pérdidas salen; el conteo físico muestra lo que no cuadra.
        {huevos && " Todo va en huevos (unidades): una venta de 1 anaquel son 30 huevos y una donación de 1 bolsa son 20."}
      </p>

      <form className="mb-4 flex flex-wrap items-end gap-2" method="get">
        <label className="text-xs text-ranch-marron/70">Producto<br />
          <select name="producto" defaultValue={prod.id} className={input}>{productos.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select>
        </label>
        <label className="text-xs text-ranch-marron/70">Desde<br /><input type="date" name="desde" defaultValue={desde} max={hoy} className={input} /></label>
        <label className="text-xs text-ranch-marron/70">Hasta<br /><input type="date" name="hasta" defaultValue={hasta} max={hoy} className={input} /></label>
        <button className="rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema">Ver</button>
      </form>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {kpis.map(([l, v, nota]) => (
          <div key={l} className={`${card} p-3 ${l === "Diferencia de conteo" && v < 0 ? "border-red-300" : ""}`}>
            <p className="text-xs uppercase text-ranch-marron/60">{l}</p>
            <p className={`text-xl font-black ${l === "Diferencia de conteo" && v < 0 ? "text-red-700" : "text-ranch-marron"}`}>{cant(v)} <span className="text-sm font-semibold">{unidadVista}</span></p>
            {huevos && v !== 0 && <p className="text-xs text-ranch-marron/60">= {formatearCantidad(huevosDe(prod, v) / 30)} anaqueles</p>}
            {nota && <p className="text-xs text-ranch-marron/60">{nota}</p>}
          </div>
        ))}
      </div>

      <h2 className="mb-2 font-bold text-ranch-marron">Día a día{huevos ? " (en huevos)" : ` (en ${prod.unidad})`}</h2>
      <div className={`${card} mb-5 overflow-x-auto`}>
        <table className="w-full text-xs tabular-nums uppercase leading-tight whitespace-nowrap">
          <thead>
            <tr className="border-b border-ranch-marron/15 text-xs uppercase text-ranch-marron/50">
              <th className="px-3 py-1 text-left">Día</th><th className="px-3 py-1 text-right">Inicio</th><th className="px-3 py-1 text-right">+ Producción</th>
              <th className="px-3 py-1 text-right">− Venta</th><th className="px-3 py-1 text-right">− Donación</th><th className="px-3 py-1 text-right">− Consumo</th>
              <th className="px-3 py-1 text-right">− Pérdida</th><th className="px-3 py-1 text-right">Conteo ±</th><th className="px-3 py-1 text-right">Saldo</th>
            </tr>
          </thead>
          <tbody>
            {!t.dias.length && <tr><td colSpan={9} className="px-3 py-6 text-center text-ranch-marron/50 normal-case">Sin movimientos en el período.</td></tr>}
            {t.dias.map((d) => (
              <tr key={d.fecha} className="border-b border-ranch-marron/10">
                <td className="px-3 py-0.5">{fechaCorta(d.fecha)}</td>
                <td className="px-3 py-0.5 text-right text-ranch-marron/60">{cant(d.inicial)}</td>
                <td className="px-3 py-0.5 text-right text-green-700">{q2(d.produccion)}</td>
                <td className="px-3 py-0.5 text-right">{q2(d.venta)}</td>
                <td className="px-3 py-0.5 text-right">{q2(d.donacion)}</td>
                <td className="px-3 py-0.5 text-right">{q2(d.consumo_interno)}</td>
                <td className="px-3 py-0.5 text-right">{q2(d.perdida)}</td>
                <td className={`px-3 py-0.5 text-right ${d.ajuste < 0 ? "font-bold text-red-700" : d.ajuste > 0 ? "text-green-700" : ""}`}>{d.ajuste ? `${d.ajuste > 0 ? "+" : ""}${cant(d.ajuste)}` : "—"}</td>
                <td className={`px-3 py-0.5 text-right font-bold ${d.final < 0 ? "text-red-700" : ""}`}>{cant(d.final)}</td>
              </tr>
            ))}
            {t.dias.length > 0 && (
              <tr className="bg-ranch-crema/50 font-bold">
                <td className="px-3 py-0.5">Total</td><td className="px-3 py-0.5 text-right">{cant(t.inicial)}</td>
                <td className="px-3 py-0.5 text-right">{q2(t.totales.produccion)}</td>
                <td className="px-3 py-0.5 text-right">{q2(t.totales.venta)}</td>
                <td className="px-3 py-0.5 text-right">{q2(t.totales.donacion)}</td>
                <td className="px-3 py-0.5 text-right">{q2(t.totales.consumo_interno)}</td>
                <td className="px-3 py-0.5 text-right">{q2(t.totales.perdida)}</td>
                <td className="px-3 py-0.5 text-right">{t.totales.ajuste ? cant(t.totales.ajuste) : "—"}</td>
                <td className="px-3 py-0.5 text-right">{cant(t.final)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="lg:col-span-2">
          <h2 className="mb-2 font-bold text-ranch-marron">A dónde fue (salidas del período)</h2>
          <ul className={`${card} max-h-[28rem] divide-y divide-ranch-marron/10 overflow-y-auto text-xs uppercase leading-tight`}>
            {!salidas.length && <li className="px-3 py-6 text-center text-ranch-marron/50 normal-case">Sin salidas.</li>}
            {salidas.map((m) => {
              const detalle = [m.cliente, m.empleado?.nombre, m.motivo].filter(Boolean).join(" · ");
              return (
                <li key={m.id} className="flex items-center justify-between gap-2 whitespace-nowrap px-3 py-0.5">
                  <span className="flex min-w-0 items-center">
                    <span className="text-[10px] text-ranch-marron/60">{fechaCorta(iso(m.fecha))}</span><span className="mx-1">·</span><b>{ETIQUETA_MOV_PRODUCTO[m.tipo as TipoMovProducto]}</b>
                    {detalle && <span title={detalle} className="ml-2 max-w-[18rem] truncate text-[10px] text-ranch-marron/60">{detalle}</span>}
                  </span>
                  <span className="text-right tabular-nums">{m.tipo === "ajuste" ? "= " : "− "}{cant(Number(m.cantidad))} <span className="normal-case">{unidadVista}</span>{m.valor ? <span className="ml-2 text-[10px]">{formatearCOP(m.valor)}</span> : null}</span>
                </li>
              );
            })}
          </ul>
        </section>
        <section>
          <h2 className="mb-2 font-bold text-ranch-marron">Donaciones por trabajador</h2>
          <ul className={`${card} divide-y divide-ranch-marron/10 text-xs uppercase leading-tight`}>
            {!porTrabajador.size && <li className="px-3 py-6 text-center text-ranch-marron/50 normal-case">Sin donaciones.</li>}
            {[...porTrabajador].sort((a, b) => b[1] - a[1]).map(([n, c]) => (
              <li key={n} className="flex justify-between gap-2 whitespace-nowrap px-3 py-0.5">
                <span>{n}</span>
                <b className="tabular-nums normal-case">{huevos ? `${formatearNumero(huevosDe(prod, c), { max: 3 })} huevos (${formatearCantidad(huevosDe(prod, c) / 20)} bolsas)` : formatearCantidad(c, prod.unidad)}</b>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
