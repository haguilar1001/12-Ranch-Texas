import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { fechaBogota, formatearFechaHoraBogota } from "@/lib/tiempo";
import { formatearCOP, formatearMiles } from "@/lib/dinero/cop";
import { reporteAlimentos, reporteAnimales, reporteConsumo, reporteConsumoDiario, reporteDietas, reporteEquipos, type Novedad } from "@/lib/reportes/inventario";
import type { Agrupacion, LineaConsumo } from "@/lib/animales/consumo-mensual";
import { pluralizarUnidad } from "@/lib/animales/unidades";
import BotonImprimir from "./BotonImprimir";
import { formatearNumero } from "@/lib/dinero/numero";
import { racionesParaPlanilla } from "@/lib/animales/planilla-bd";
import { armarDespacho, diaEntrega, textoDespacho, textoEntrega, type Despacho } from "@/lib/animales/despacho";
import { ETIQUETA_FRANJA } from "@/lib/animales/planilla";
import { textoCompra } from "@/lib/animales/unidades";
import { sumarDias } from "@/lib/animales/vigencia";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** El nombre del PDF sale del título de la página: "Alimentos 20-12-2026" en las hojas de alimentos del día. */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ r?: string; fecha?: string }> }) {
  const sp = await searchParams;
  if (sp.r !== "entrega" && sp.r !== "despacho") return {};
  const f = /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha ?? "") ? sp.fecha! : fechaBogota();
  return { title: { absolute: `Alimentos ${f.slice(8, 10)}-${f.slice(5, 7)}-${f.slice(0, 4)}${sp.r === "despacho" ? " despacho" : ""}` } };
}

type Clave = "entrega" | "despacho" | "diario" | "animales" | "alimentos" | "dietas" | "consumo" | "equipos";
const REPORTES: Array<{ clave: Clave; titulo: string; granja: boolean }> = [
  { clave: "entrega", titulo: "Entrega de alimentos al jornalero", granja: true },
  { clave: "despacho", titulo: "Despacho de alimentos del día", granja: true },
  { clave: "diario", titulo: "Consumo diario por animal", granja: true },
  { clave: "animales", titulo: "Inventario de animales", granja: true },
  { clave: "alimentos", titulo: "Inventario de alimentos", granja: true },
  { clave: "dietas", titulo: "Dietas vigentes", granja: true },
  { clave: "consumo", titulo: "Consumo mensual por grupo", granja: true },
  { clave: "equipos", titulo: "Inventario de equipos", granja: false },
];

const num = (n: number, dec = 2) => formatearNumero(n, { max: dec });
const kg = (g: number) => (g >= 1000 || g === 0 ? `${num(g / 1000)} kg` : `${num(g, 0)} g`);
const ESTADO_EQUIPO: Record<string, string> = { operativo: "Operativo", en_mantenimiento: "En mantenimiento", fuera_servicio: "Fuera de servicio", dado_de_baja: "Dado de baja" };
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Estilos de tabla: bordes finos que se ven bien en pantalla y en papel.
const th = "border border-ranch-marron/30 bg-ranch-crema px-2 py-1 text-left text-[11px] font-bold uppercase text-ranch-marron";
const td = "border border-ranch-marron/20 px-2 py-1 align-top";
const der = "text-right tabular-nums";

export default async function ReportesInventarioPage({
  searchParams,
}: {
  searchParams: Promise<{ r?: string; mes?: string; dias?: string; ag?: string; fecha?: string; al?: string }>;
}) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  const veGranja = tieneRol(s.rol, "consulta") || puedeOperarGranja(s.rol);
  const veEquipos = tieneRol(s.rol, "supervisor");
  const disponibles = REPORTES.filter((x) => (x.granja ? veGranja : veEquipos));
  if (disponibles.length === 0) return <main className="p-6">Sin acceso.</main>;

  const sp = await searchParams;
  const hoy = fechaBogota();
  // Sin reporte elegido abre el inventario de animales, como antes; el despacho se pide con r=despacho.
  const actual = disponibles.find((x) => x.clave === sp.r) ?? disponibles.find((x) => x.clave === "animales") ?? disponibles[0];
  const fechaDespacho = /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha ?? "") ? sp.fecha! : hoy;
  const mes = /^\d{4}-\d{2}$/.test(sp.mes ?? "") && sp.mes! <= hoy.slice(0, 7) ? sp.mes! : hoy.slice(0, 7);
  const [anio, m] = mes.split("-").map(Number);
  const desde = new Date(`${mes}-01T00:00:00-05:00`);
  const hasta = new Date(`${m === 12 ? anio + 1 : anio}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01T00:00:00-05:00`);
  const nombreMes = `${MESES[m - 1]} de ${anio}`;
  const dias = Math.min(90, Math.max(1, Number(sp.dias) || 15));
  const agrupar: Agrupacion = sp.ag === "grupo" ? "grupo" : "categoria";

  const listaAlimentos = actual.clave === "diario"
    ? await prisma.alimento.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: { nombre: "asc" } })
    : [];
  let cuerpo: ReactNode;
  let horizontal = false;
  if (actual.clave === "entrega") {
    cuerpo = <EntregaJornalero datos={armarDespacho(await racionesParaPlanilla(fechaDespacho), fechaDespacho)} />;
  }
  else if (actual.clave === "despacho") {
    horizontal = true;
    cuerpo = <DespachoDia datos={armarDespacho(await racionesParaPlanilla(fechaDespacho), fechaDespacho)} />;
  }
  else if (actual.clave === "diario") {
    cuerpo = <ConsumoDiario datos={await reporteConsumoDiario(sp.al || null)} />;
  }
  else if (actual.clave === "animales") {
    horizontal = true;
    const [datos, consumo, porCategoria] = await Promise.all([reporteAnimales(desde, hasta), reporteConsumo("grupo"), reporteConsumo("categoria")]);
    cuerpo = <Animales datos={datos} nombreMes={nombreMes} consumo={consumo} porCategoria={porCategoria} />;
  }
  else if (actual.clave === "alimentos") cuerpo = <Alimentos datos={await reporteAlimentos(dias)} dias={dias} />;
  else if (actual.clave === "dietas") cuerpo = <Dietas datos={await reporteDietas()} />;
  else if (actual.clave === "consumo") { horizontal = true; cuerpo = <Consumo datos={await reporteConsumo(agrupar)} agrupar={agrupar} />; }
  else { horizontal = true; cuerpo = <Equipos datos={await reporteEquipos(desde, hasta)} nombreMes={nombreMes} />; }

  return (
    <main className="mx-auto max-w-6xl p-4 print:max-w-none print:p-0">
      <style>{`@media print { @page { size: letter ${horizontal ? "landscape" : "portrait"}; margin: 0 } .marco > tbody > tr, .marco > tbody > tr > td { break-inside: auto !important } }
        .marco-hueco { display: none } @media print { .marco-hueco { display: block; height: 13mm } body { background: white !important } tr, td, th { break-inside: avoid } thead { display: table-header-group } }`}</style>

      {/* Barra de control: no se imprime. */}
      <div className="mb-4 space-y-3 print:hidden">
        <div className="flex flex-wrap gap-2">
          {disponibles.map((x) => (
            <a
              key={x.clave}
              href={`/admin/reportes/inventarios?r=${x.clave}&mes=${mes}&dias=${dias}`}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ${x.clave === actual.clave ? "bg-ranch-marron text-ranch-crema" : "border border-ranch-marron/30 text-ranch-marron hover:bg-white"}`}
            >
              {x.titulo}
            </a>
          ))}
        </div>
        <form className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="r" value={actual.clave} />
          {(actual.clave === "animales" || actual.clave === "equipos") && (
            <label className="flex items-center gap-2 text-ranch-marron/70">
              Novedades del mes
              <input type="month" name="mes" defaultValue={mes} max={hoy.slice(0, 7)} className="rounded border border-ranch-marron/30 px-2 py-1" />
            </label>
          )}
          {(actual.clave === "despacho" || actual.clave === "entrega") && (
            <label className="flex items-center gap-2 text-ranch-marron/70">
              Día
              <input type="date" name="fecha" defaultValue={fechaDespacho} max={sumarDias(hoy, 7)} className="rounded border border-ranch-marron/30 px-2 py-1" />
            </label>
          )}
          {actual.clave === "diario" && (
            <label className="flex items-center gap-2 text-ranch-marron/70">
              Alimento
              <select name="al" defaultValue={sp.al ?? ""} className="rounded border border-ranch-marron/30 px-2 py-1">
                <option value="">Todos</option>
                {listaAlimentos.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
              </select>
            </label>
          )}
          {actual.clave === "alimentos" && (
            <label className="flex items-center gap-2 text-ranch-marron/70">
              Comprar para
              <input type="number" name="dias" min={1} max={90} defaultValue={dias} className="w-20 rounded border border-ranch-marron/30 px-2 py-1" />
              días
            </label>
          )}
          {actual.clave === "consumo" && (
            <label className="flex items-center gap-2 text-ranch-marron/70">
              Agrupar por
              <select name="ag" defaultValue={agrupar} className="rounded border border-ranch-marron/30 px-2 py-1">
                <option value="categoria">Categoría (equinos, gallinas…)</option>
                <option value="grupo">Animal o grupo</option>
              </select>
            </label>
          )}
          {actual.clave !== "dietas" && (
            <button className="rounded border border-ranch-marron/30 px-3 py-1 font-semibold text-ranch-marron">Ver</button>
          )}
          <span className="ml-auto" />
          {actual.clave === "diario" && (
            <a href={`/admin/reportes/inventarios/diario-xlsx${sp.al ? `?al=${encodeURIComponent(sp.al)}` : ""}`} className="rounded-lg border border-ranch-marron/30 px-4 py-1.5 text-sm font-semibold text-ranch-marron hover:bg-white">⬇ Excel</a>
          )}
          {actual.clave === "animales" && (
            <a href="/admin/animales/xlsx" className="rounded-lg border border-ranch-marron/30 px-4 py-1.5 text-sm font-semibold text-ranch-marron hover:bg-white">⬇ Excel inventario</a>
          )}
          {(actual.clave === "consumo" || actual.clave === "animales") && (
            <a href={`/admin/reportes/inventarios/consumo-xlsx?ag=${actual.clave === "animales" ? "grupo" : agrupar}`} className="rounded-lg border border-ranch-marron/30 px-4 py-1.5 text-sm font-semibold text-ranch-marron hover:bg-white">{actual.clave === "animales" ? "⬇ Excel consumo" : "⬇ Excel"}</a>
          )}
          <BotonImprimir />
        </form>
        <p className="text-xs text-ranch-marron/50">
          En la ventana de impresión elija <strong>Guardar como PDF</strong> como destino.
          {horizontal ? " Este reporte sale en hoja horizontal." : ""}
        </p>
      </div>

      {/* Márgenes de impresión propios: la página va a 0 y el hueco de arriba y abajo se repite en
          cada hoja (thead/tfoot de este marco), así no dependen de la opción «Márgenes» del navegador. */}
      <table className="marco w-full border-collapse"><thead><tr><td className="p-0"><div className="marco-hueco" /></td></tr></thead>
      <tfoot><tr><td className="p-0"><div className="marco-hueco" /></td></tr></tfoot><tbody><tr><td className="p-0 align-top">
      <section className="rounded-2xl border-2 border-ranch-marron/20 bg-white p-5 text-sm text-ranch-marron print:rounded-none print:border-0 print:px-[14mm] print:py-0">
        <header className="mb-4 flex items-center gap-4 border-b-2 border-ranch-marron pb-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Ranch Texas" className="h-14 w-auto" />
          <div className="flex-1">
            <h1 className="text-lg font-black uppercase tracking-wide">Parque Ranch Texas — {actual.titulo}</h1>
            <p className="text-xs text-ranch-marron/70">Corte: {formatearFechaHoraBogota(new Date())} · Generado por {s.nombre}</p>
          </div>
        </header>

        {cuerpo}

        <footer className="mt-10 grid grid-cols-2 gap-10 text-xs text-ranch-marron/70" style={{ breakInside: "avoid" }}>
          {(actual.clave === "entrega" || actual.clave === "despacho" ? ["Entregó (bodega)", "Recibió (jornalero)"] : ["Elaboró", "Revisó"]).map((f) => (
            <div key={f}>
              <div className="mt-8 border-t border-ranch-marron/60 pt-1">{f} — nombre y firma</div>
            </div>
          ))}
        </footer>
      </section>
      </td></tr></tbody></table>
    </main>
  );
}

// ------------------------------------------------------------------ piezas

function Resumen({ items }: { items: Array<[string, string]> }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 print:grid-cols-4">
      {items.map(([k, v]) => (
        <div key={k} className="rounded-lg border border-ranch-marron/25 px-3 py-2">
          <p className="text-base font-black tabular-nums">{v}</p>
          <p className="text-[10px] uppercase tracking-wide text-ranch-marron/60">{k}</p>
        </div>
      ))}
    </div>
  );
}

function Novedades({ titulo, novedades, unidad }: { titulo: string; novedades: Novedad[]; unidad: string }) {
  return (
    <div className="mt-6" style={{ breakInside: "avoid" }}>
      <h2 className="mb-2 text-sm font-bold uppercase">{titulo}</h2>
      {novedades.length === 0 ? (
        <p className="text-xs text-ranch-marron/60">Sin novedades registradas en el mes.</p>
      ) : (
        <table className="w-full max-w-xl border-collapse text-xs">
          <thead><tr><th className={th}>Novedad</th><th className={`${th} ${der}`}>Registros</th><th className={`${th} ${der}`}>{unidad}</th><th className={`${th} ${der}`}>Valor</th></tr></thead>
          <tbody>
            {novedades.map((n) => (
              <tr key={n.tipo}>
                <td className={td}>{n.tipo}</td>
                <td className={`${td} ${der}`}>{formatearMiles(n.movimientos)}</td>
                <td className={`${td} ${der}`}>{formatearMiles(n.cantidad)}</td>
                <td className={`${td} ${der}`}>{n.valor > 0 ? formatearCOP(n.valor) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ reportes

function Animales({ datos, nombreMes, consumo, porCategoria }: { datos: Awaited<ReturnType<typeof reporteAnimales>>; nombreMes: string; consumo: Awaited<ReturnType<typeof reporteConsumo>>; porCategoria: Awaited<ReturnType<typeof reporteConsumo>> }) {
  return (
    <>
      <Resumen items={[
        ["Cabezas", formatearMiles(datos.totalCabezas)],
        ["Grupos", formatearMiles(datos.totalGrupos)],
        ["Categorías", formatearMiles(datos.categorias.length)],
        ["Alimento / mes", formatearCOP(datos.costoMes)],
      ]} />
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className={th}>Grupo</th><th className={th}>Especie</th><th className={th}>Ubicación</th>
            <th className={th}>Estado</th><th className={`${th} ${der}`}>Cabezas</th><th className={`${th} ${der}`}>Alimento / mes</th>
          </tr>
        </thead>
        <tbody>
          {datos.categorias.map((c) => (
            <CategoriaFilas key={c.nombre} c={c} />
          ))}
          <tr className="bg-ranch-crema font-black">
            <td className={td} colSpan={4}>TOTAL</td>
            <td className={`${td} ${der}`}>{formatearMiles(datos.totalCabezas)}</td>
            <td className={`${td} ${der}`}>{formatearCOP(datos.costoMes)}</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-2 text-[10px] text-ranch-marron/60">
        El costo de alimento usa las dietas vigentes y el censo actual. Las raciones de una categoría completa (p. ej. aves al lote)
        se suman en el subtotal de la categoría.{datos.enCero > 0 ? ` No se listan ${datos.enCero} grupo(s) en 0 cabezas.` : ""}
      </p>
      <Novedades titulo={`Novedades de ${nombreMes}`} novedades={datos.novedades} unidad="Cabezas" />
      <MatrizCategorias datos={porCategoria} />
      <MatrizConsumo datos={consumo} titulo="Animal o grupo" />
    </>
  );
}

function CategoriaFilas({ c }: { c: Awaited<ReturnType<typeof reporteAnimales>>["categorias"][number] }) {
  return (
    <>
      <tr className="bg-ranch-crema/50 font-bold">
        <td className={td} colSpan={4}>{c.nombre}</td>
        <td className={`${td} ${der}`}>{formatearMiles(c.cabezas)}</td>
        <td className={`${td} ${der}`}>{c.costoMes > 0 ? formatearCOP(c.costoMes) : "—"}</td>
      </tr>
      {c.grupos.map((g, i) => (
        <tr key={`${g.nombre}-${i}`}>
          <td className={`${td} whitespace-nowrap pl-5`}>{g.nombre}</td>
          <td className={`${td} whitespace-nowrap`}>{g.especie ?? "—"}</td>
          <td className={`${td} whitespace-nowrap`}>{g.recinto ?? "SIN UBICAR"}</td>
          <td className={`${td} whitespace-nowrap`}>{g.estado.toUpperCase()}</td>
          <td className={`${td} ${der}`}>{formatearMiles(g.cabezas)}</td>
          <td className={`${td} ${der}`}>{g.costoMes > 0 ? formatearCOP(g.costoMes) : "—"}</td>
        </tr>
      ))}
    </>
  );
}

function Alimentos({ datos, dias }: { datos: Awaited<ReturnType<typeof reporteAlimentos>>; dias: number }) {
  const compra = datos.filas.filter((f) => f.comprar > 0);
  const u = (n: number | null, pres: string) => (n === null ? "—" : `${num(n)} ${pres}${n === 1 ? "" : "s"}`);
  return (
    <>
      <Resumen items={[
        ["Valor en bodega", formatearCOP(datos.valorBodega)],
        ["Consumo / día", formatearCOP(Math.round(datos.costoDia))],
        ["Alcanzan < 3 días", formatearMiles(datos.filas.filter((f) => f.dias !== null && f.dias < 3).length)],
        [`Compra para ${dias} días`, formatearCOP(datos.totalCompra)],
      ]} />
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className={th}>Alimento</th><th className={th}>Presentación</th><th className={`${th} ${der}`}>Costo unidad</th>
            <th className={`${th} ${der}`}>Existencia</th><th className={`${th} ${der}`}>Valor</th>
            <th className={`${th} ${der}`}>Consumo / día</th><th className={`${th} ${der}`}>Alcanza</th>
          </tr>
        </thead>
        <tbody>
          {datos.filas.map((f) => (
            <tr key={f.nombre} className={f.existencia < 0 ? "text-red-700" : ""}>
              <td className={`${td} font-semibold`}>{f.nombre}</td>
              <td className={td}>{f.presentacion}{f.porUnidad > 0 ? ` de ${kg(f.porUnidad)}` : ""}</td>
              <td className={`${td} ${der}`}>{f.costoUnitario ? formatearCOP(f.costoUnitario) : "—"}</td>
              <td className={`${td} ${der}`}>{f.existenciaTexto}<span className="block text-[10px] text-ranch-marron/55">{f.existenciaPeso}</span></td>
              <td className={`${td} ${der}`}>{f.valor > 0 ? formatearCOP(f.valor) : "—"}</td>
              <td className={`${td} ${der}`}>{f.consumoDiaTexto ?? "sin dieta"}{f.consumoDiaPeso && <span className="block text-[10px] text-ranch-marron/55">{f.consumoDiaPeso}</span>}</td>
              <td className={`${td} ${der} ${f.dias !== null && f.dias < 3 ? "font-bold text-red-700" : ""}`}>
                {f.dias === null ? "—" : `${formatearMiles(f.dias)} día${f.dias === 1 ? "" : "s"}`}
              </td>
            </tr>
          ))}
          <tr className="bg-ranch-crema font-black">
            <td className={td} colSpan={4}>TOTAL EN BODEGA</td>
            <td className={`${td} ${der}`}>{formatearCOP(datos.valorBodega)}</td>
            <td className={td} colSpan={2}></td>
          </tr>
        </tbody>
      </table>

      <div className="mt-6" style={{ breakInside: "avoid" }}>
        <h2 className="mb-1 text-sm font-bold uppercase">Pedido sugerido para {dias} días</h2>
        <p className="mb-2 text-[10px] text-ranch-marron/60">Consumo de {dias} días según las dietas vigentes, menos lo que hay en bodega, redondeado a la presentación completa.</p>
        {compra.length === 0 ? (
          <p className="text-xs">La bodega alcanza para {dias} días: no hay que pedir nada.</p>
        ) : (
          <table className="w-full max-w-2xl border-collapse text-xs">
            <thead><tr><th className={th}>Alimento</th><th className={`${th} ${der}`}>Pedir</th><th className={`${th} ${der}`}>Costo unidad</th><th className={`${th} ${der}`}>Total</th></tr></thead>
            <tbody>
              {compra.map((f) => (
                <tr key={f.nombre}>
                  <td className={td}>{f.nombre}</td>
                  <td className={`${td} ${der}`}>{formatearMiles(f.comprar)} {f.presentacion}{f.comprar === 1 ? "" : "s"}</td>
                  <td className={`${td} ${der}`}>{f.costoUnitario ? formatearCOP(f.costoUnitario) : "—"}</td>
                  <td className={`${td} ${der}`}>{formatearCOP(f.costoCompra)}</td>
                </tr>
              ))}
              <tr className="bg-ranch-crema font-black">
                <td className={td} colSpan={3}>TOTAL DEL PEDIDO</td>
                <td className={`${td} ${der}`}>{formatearCOP(datos.totalCompra)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function Dietas({ datos }: { datos: Awaited<ReturnType<typeof reporteDietas>> }) {
  return (
    <>
      <Resumen items={[
        ["Raciones activas", formatearMiles(datos.filas.length)],
        ["Grupos con dieta", formatearMiles(new Set(datos.filas.map((f) => f.destino)).size)],
        ["Costo / día", formatearCOP(Math.round(datos.costoMes / 30))],
        ["Costo / mes", formatearCOP(datos.costoMes)],
      ]} />
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className={th}>Grupo</th><th className={`${th} ${der}`}>Cabezas</th><th className={th}>Alimento</th>
            <th className={th}>Ración</th><th className={`${th} ${der}`}>Total / día</th><th className={`${th} ${der}`}>Costo / mes</th>
          </tr>
        </thead>
        <tbody>
          {datos.filas.map((f, i) => (
            <tr key={i}>
              <td className={`${td} font-semibold`}>{f.destino}</td>
              <td className={`${td} ${der}`}>{formatearMiles(f.cabezas)}</td>
              <td className={td}>{f.alimento}{f.consumoLibre && <span className="block text-[10px] text-ranch-marron/55">consumo libre</span>}</td>
              <td className={td}>{f.racionTexto} {f.modo} · {f.frecuencia}{f.obs && <span className="block text-[10px] text-ranch-marron/55">{f.obs}</span>}</td>
              <td className={`${td} ${der}`}>{f.totalDiaTexto}</td>
              <td className={`${td} ${der}`}>{formatearCOP(f.costoMes)}</td>
            </tr>
          ))}
          <tr className="bg-ranch-crema font-black">
            <td className={td} colSpan={5}>TOTAL</td>
            <td className={`${td} ${der}`}>{formatearCOP(datos.costoMes)}</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-2 text-[10px] text-ranch-marron/60">Mes de 30 días. "Por animal" se multiplica por las cabezas actuales del grupo; "al lote" es el total del grupo.</p>
    </>
  );
}

function Equipos({ datos, nombreMes }: { datos: Awaited<ReturnType<typeof reporteEquipos>>; nombreMes: string }) {
  return (
    <>
      <Resumen items={[
        ["Registros", formatearMiles(datos.registros)],
        ["Unidades", formatearMiles(datos.unidades)],
        ["Valor de compra", formatearCOP(datos.valor)],
        ["Por estado", datos.porEstado.map((e) => `${ESTADO_EQUIPO[e.estado] ?? e.estado}: ${formatearMiles(e.unidades)}`).join(" · ") || "—"],
      ]} />
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className={th}>Código</th><th className={th}>Equipo</th><th className={th}>Marca · referencia</th>
            <th className={th}>Ubicación</th><th className={th}>Estado</th><th className={`${th} ${der}`}>Cant.</th>
            <th className={`${th} ${der}`}>Valor unit.</th><th className={`${th} ${der}`}>Valor total</th>
            <th className={th}>Responsable</th><th className={th}>Garantía</th>
          </tr>
        </thead>
        <tbody>
          {datos.grupos.map((g) => (
            <GrupoEquipoFilas key={g.nombre} g={g} />
          ))}
          <tr className="bg-ranch-crema font-black">
            <td className={td} colSpan={5}>TOTAL</td>
            <td className={`${td} ${der}`}>{formatearMiles(datos.unidades)}</td>
            <td className={td}></td>
            <td className={`${td} ${der}`}>{formatearCOP(datos.valor)}</td>
            <td className={td} colSpan={2}></td>
          </tr>
        </tbody>
      </table>
      {datos.registros === 0 && <p className="mt-2 text-xs">Todavía no hay equipos cargados.</p>}
      <Novedades titulo={`Novedades de ${nombreMes}`} novedades={datos.novedades} unidad="Unidades" />
    </>
  );
}

function GrupoEquipoFilas({ g }: { g: Awaited<ReturnType<typeof reporteEquipos>>["grupos"][number] }) {
  return (
    <>
      <tr className="bg-ranch-crema/50 font-bold">
        <td className={td} colSpan={5}>{g.nombre}</td>
        <td className={`${td} ${der}`}>{formatearMiles(g.unidades)}</td>
        <td className={td}></td>
        <td className={`${td} ${der}`}>{g.valor > 0 ? formatearCOP(g.valor) : "—"}</td>
        <td className={td} colSpan={2}></td>
      </tr>
      {g.equipos.map((e, i) => (
        <tr key={`${e.nombre}-${i}`}>
          <td className={td}>{e.codigo ?? "—"}</td>
          <td className={`${td} font-semibold`}>{e.nombre}</td>
          <td className={td}>{e.marcaRef || "—"}</td>
          <td className={td}>{e.ubicacion || "—"}</td>
          <td className={td}>{ESTADO_EQUIPO[e.estado] ?? e.estado}</td>
          <td className={`${td} ${der}`}>{formatearMiles(e.cantidad)}</td>
          <td className={`${td} ${der}`}>{e.valorUnitario ? formatearCOP(e.valorUnitario) : "—"}</td>
          <td className={`${td} ${der}`}>{e.valorTotal > 0 ? formatearCOP(e.valorTotal) : "—"}</td>
          <td className={td}>{e.responsable ?? "—"}</td>
          <td className={td}>{e.garantia ? fechaBogota(e.garantia) : "—"}</td>
        </tr>
      ))}
    </>
  );
}

const cantCompra = (l: LineaConsumo) =>
  l.mesCompra === null ? "—" : `${formatearNumero(l.mesCompra, { max: 2 })} ${pluralizarUnidad(l.alimento.unidad_medida, l.mesCompra)}`;
const cantPeso = (l: LineaConsumo) => `${formatearNumero(l.mesPeso, { max: l.unidadPeso === "und" ? 0 : 2 })} ${l.unidadPeso}`;

function Consumo({ datos, agrupar }: { datos: Awaited<ReturnType<typeof reporteConsumo>>; agrupar: Agrupacion }) {
  return (
    <>
      <Resumen items={[
        [agrupar === "categoria" ? "Categorías" : "Animales o grupos", formatearMiles(datos.grupos.length)],
        ["Alimentos", formatearMiles(datos.porAlimento.length)],
        ["Costo / día", formatearCOP(Math.round(datos.costoMes / 30))],
        ["Costo / mes", formatearCOP(datos.costoMes)],
      ]} />
      <h2 className="mb-1 mt-2 text-xs font-black uppercase">Por {agrupar === "categoria" ? "categoría" : "animal o grupo"}</h2>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className={th}>{agrupar === "categoria" ? "Categoría" : "Animal / grupo"}</th><th className={th}>Alimento</th>
            <th className={`${th} ${der}`}>Consumo / mes</th><th className={`${th} ${der}`}>Peso / mes</th>
            <th className={`${th} ${der}`}>Costo / mes</th><th className={`${th} ${der}`}>% del grupo</th>
          </tr>
        </thead>
        <tbody>
          {datos.grupos.map((g) => (
            <GrupoConsumoFilas key={`${g.categoria}|${g.nombre}`} g={g} mostrarCategoria={agrupar === "grupo"} />
          ))}
          <tr className="bg-ranch-crema font-black">
            <td className={td} colSpan={4}>TOTAL</td>
            <td className={`${td} ${der}`}>{formatearCOP(datos.costoMes)}</td>
            <td className={td}></td>
          </tr>
        </tbody>
      </table>

      <h2 className="mb-1 mt-6 text-xs font-black uppercase" style={{ breakBefore: "auto" }}>Total por alimento (lo que hay que comprar al mes)</h2>
      <table className="w-full border-collapse text-xs" style={{ breakInside: "avoid" }}>
        <thead>
          <tr>
            <th className={th}>Alimento</th><th className={`${th} ${der}`}>Consumo / mes</th><th className={`${th} ${der}`}>Peso / mes</th>
            <th className={`${th} ${der}`}>Costo / mes</th><th className={`${th} ${der}`}>% del total</th>
          </tr>
        </thead>
        <tbody>
          {datos.porAlimento.map((l) => (
            <tr key={l.alimentoId}>
              <td className={`${td} font-semibold`}>{l.alimento.nombre}</td>
              <td className={`${td} ${der}`}>{cantCompra(l)}</td>
              <td className={`${td} ${der}`}>{cantPeso(l)}</td>
              <td className={`${td} ${der}`}>{formatearCOP(l.costoMes)}</td>
              <td className={`${td} ${der}`}>{datos.costoMes > 0 ? `${formatearNumero((l.costoMes / datos.costoMes) * 100, { max: 1 })} %` : "—"}</td>
            </tr>
          ))}
          <tr className="bg-ranch-crema font-black">
            <td className={td} colSpan={3}>TOTAL</td>
            <td className={`${td} ${der}`}>{formatearCOP(datos.costoMes)}</td>
            <td className={td}></td>
          </tr>
        </tbody>
      </table>
      <p className="mt-2 text-[10px] text-ranch-marron/60">
        Según las dietas vigentes hoy y las cabezas actuales, mes de 30 días. No incluye la alimentación por fuera de la dieta.
      </p>
      {agrupar === "categoria" ? <MatrizCategorias datos={datos} /> : <MatrizConsumo datos={datos} titulo="Animal o grupo" />}
    </>
  );
}

function GrupoConsumoFilas({ g, mostrarCategoria }: { g: Awaited<ReturnType<typeof reporteConsumo>>["grupos"][number]; mostrarCategoria: boolean }) {
  return (
    <>
      {g.lineas.map((l, i) => (
        <tr key={l.alimentoId}>
          {i === 0 && (
            <td className={`${td} font-semibold`} rowSpan={g.lineas.length + 1}>
              {g.nombre}{mostrarCategoria && g.nombre !== g.categoria && <span className="block text-[10px] font-normal text-ranch-marron/55">{g.categoria}</span>}
            </td>
          )}
          <td className={td}>{l.alimento.nombre}</td>
          <td className={`${td} ${der}`}>{cantCompra(l)}</td>
          <td className={`${td} ${der}`}>{cantPeso(l)}</td>
          <td className={`${td} ${der}`}>{formatearCOP(l.costoMes)}</td>
          <td className={`${td} ${der}`}>{g.costoMes > 0 ? `${formatearNumero((l.costoMes / g.costoMes) * 100, { max: 1 })} %` : "—"}</td>
        </tr>
      ))}
      <tr className="bg-ranch-crema/50 font-bold">
        <td className={td} colSpan={3}>Subtotal</td>
        <td className={`${td} ${der}`}>{formatearCOP(g.costoMes)}</td>
        <td className={td}></td>
      </tr>
    </>
  );
}

/** Cuadro grupos × alimentos: cantidad al mes en unidad de compra y el mismo cuadro valorizado. */
function MatrizConsumo({ datos, titulo }: { datos: Awaited<ReturnType<typeof reporteConsumo>>; titulo: string }) {
  const cols = datos.porAlimento;
  const celda = (g: (typeof datos.grupos)[number], id: string) => g.lineas.find((l) => l.alimentoId === id);
  const cab = "border border-ranch-marron/30 bg-ranch-crema px-1 py-1 text-right text-[9px] font-bold uppercase leading-tight text-ranch-marron";
  const c = "border border-ranch-marron/20 px-1 py-0.5 text-right tabular-nums whitespace-nowrap";
  const nombre = "border border-ranch-marron/20 px-1 py-0.5 whitespace-nowrap font-semibold";
  const cuadro = (valorizado: boolean) => (
    <table className="w-full border-collapse text-[10px]" style={{ breakInside: "auto" }}>
      <thead>
        <tr>
          <th className={`${cab} text-left`}>{titulo}</th>
          {cols.map((l) => (
            <th key={l.alimentoId} className={cab}>
              {l.alimento.nombre}
              {!valorizado && <span className="block font-normal normal-case">{l.alimento.unidad_medida}</span>}
            </th>
          ))}
          {valorizado && <th className={cab}>Total</th>}
        </tr>
      </thead>
      <tbody>
        {datos.grupos.map((g) => (
          <tr key={`${g.categoria}|${g.nombre}`}>
            <td className={nombre}>{g.nombre}</td>
            {cols.map((l) => {
              const x = celda(g, l.alimentoId);
              return (
                <td key={l.alimentoId} className={c}>
                  {!x ? "" : valorizado ? formatearCOP(x.costoMes) : x.mesCompra === null ? `${formatearNumero(x.mesPeso, { max: 2 })} ${x.unidadPeso}` : formatearNumero(x.mesCompra, { max: 2 })}
                </td>
              );
            })}
            {valorizado && <td className={`${c} font-bold`}>{formatearCOP(g.costoMes)}</td>}
          </tr>
        ))}
        <tr className="bg-ranch-crema font-black">
          <td className={nombre}>TOTAL</td>
          {cols.map((l) => (
            <td key={l.alimentoId} className={c}>
              {valorizado ? formatearCOP(l.costoMes) : l.mesCompra === null ? `${formatearNumero(l.mesPeso, { max: 2 })} ${l.unidadPeso}` : formatearNumero(l.mesCompra, { max: 2 })}
            </td>
          ))}
          {valorizado && <td className={c}>{formatearCOP(datos.costoMes)}</td>}
        </tr>
      </tbody>
    </table>
  );
  return (
    <>
      <h2 className="mb-1 mt-6 text-xs font-black uppercase" style={{ breakBefore: "page" }}>Consumo mensual por alimento — cantidad en unidad de compra</h2>
      <div className="overflow-x-auto">{cuadro(false)}</div>
      <h2 className="mb-1 mt-6 text-xs font-black uppercase" style={{ breakBefore: "page" }}>Consumo mensual por alimento — valorizado (COP)</h2>
      <div className="overflow-x-auto">{cuadro(true)}</div>
      <p className="mt-2 text-[10px] text-ranch-marron/60">Según las dietas vigentes y las cabezas actuales, mes de 30 días.</p>
    </>
  );
}

/**
 * Cuadro por CATEGORÍAS: alimentos en filas, categorías en columnas, cantidad al mes en unidad de
 * compra y totales por fila y columna. Bultos y pacas no se suman entre sí, así que el total de cada
 * columna va en pesos; el segundo cuadro es el mismo valorizado.
 */
function MatrizCategorias({ datos }: { datos: Awaited<ReturnType<typeof reporteConsumo>> }) {
  const cats = datos.grupos;
  const cab = "border border-ranch-marron/30 bg-ranch-crema px-2 py-1 text-right text-[10px] font-bold uppercase leading-tight text-ranch-marron";
  const c = "border border-ranch-marron/20 px-2 py-0.5 text-right tabular-nums whitespace-nowrap";
  const nombre = "border border-ranch-marron/20 px-2 py-0.5 whitespace-nowrap font-semibold uppercase";
  const de = (cat: (typeof cats)[number], id: string) => cat.lineas.find((l) => l.alimentoId === id);
  const cant = (x: LineaConsumo) => (x.mesCompra === null ? `${formatearNumero(x.mesPeso, { max: 2 })} ${x.unidadPeso}` : formatearNumero(x.mesCompra, { max: 2 }));
  const cuadro = (valorizado: boolean) => (
    <table className="w-full border-collapse text-[11px]">
      <thead>
        <tr>
          <th className={`${cab} text-left`}>Alimento</th>
          {!valorizado && <th className={`${cab} text-left`}>Unidad</th>}
          {cats.map((g) => <th key={g.nombre} className={cab}>{g.nombre}</th>)}
          <th className={cab}>Total</th>
        </tr>
      </thead>
      <tbody>
        {datos.porAlimento.map((l) => (
          <tr key={l.alimentoId}>
            <td className={nombre}>{l.alimento.nombre}</td>
            {!valorizado && <td className={`${c} text-left uppercase`}>{l.mesCompra === null ? l.unidadPeso : l.alimento.unidad_medida}</td>}
            {cats.map((g) => {
              const x = de(g, l.alimentoId);
              return <td key={g.nombre} className={c}>{!x ? "" : valorizado ? formatearCOP(x.costoMes) : cant(x)}</td>;
            })}
            <td className={`${c} font-bold`}>{valorizado ? formatearCOP(l.costoMes) : cant(l)}</td>
          </tr>
        ))}
        <tr className="bg-ranch-crema font-black">
          <td className={nombre}>{valorizado ? "TOTAL" : "TOTAL ($)"}</td>
          {!valorizado && <td className={c}></td>}
          {cats.map((g) => <td key={g.nombre} className={c}>{formatearCOP(g.costoMes)}</td>)}
          <td className={c}>{formatearCOP(datos.costoMes)}</td>
        </tr>
      </tbody>
    </table>
  );
  return (
    <>
      <h2 className="mb-1 mt-6 text-xs font-black uppercase" style={{ breakBefore: "page" }}>Consumo mensual por categoría — cantidad en unidad de compra</h2>
      <div className="overflow-x-auto">{cuadro(false)}</div>
      <p className="mt-1 text-[10px] text-ranch-marron/60">Bultos, pacas y libras no se suman entre sí: el total de cada categoría va en pesos.</p>
      <h2 className="mb-1 mt-6 text-xs font-black uppercase">Consumo mensual por categoría — valorizado (COP)</h2>
      <div className="overflow-x-auto">{cuadro(true)}</div>
    </>
  );
}

const DIAS_SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
function fechaLarga(f: string): string {
  const d = new Date(`${f}T12:00:00-05:00`);
  return `${DIAS_SEMANA[d.getUTCDay()]} ${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;
}

function DespachoDia({ datos }: { datos: Despacho }) {
  const faltan = datos.alimentos.filter((a) => a.falta);
  if (datos.alimentos.length === 0) return <p>No hay dietas vigentes para ese día.</p>;
  return (
    <>
      <p className="mb-2 text-sm font-bold uppercase">Día: {fechaLarga(datos.fecha)}</p>
      <p className="mb-3 text-xs text-ranch-marron/70">
        Lo que sale de bodega para cumplir la planilla del día (dietas y suplementos vigentes). No incluye lo fuera de dieta de «solo esta vez».
      </p>
      {faltan.length > 0 && (
        <p className="mb-3 rounded border border-red-300 bg-red-50 px-2 py-1 text-xs font-semibold uppercase text-red-700">
          ⚠ No alcanza en bodega: {faltan.map((a) => a.alimento.nombre).join(", ")}
        </p>
      )}
      <h2 className="mb-1 text-xs font-black uppercase">1. Total por alimento</h2>
      <table className="mb-5 w-full border-collapse text-xs uppercase leading-tight whitespace-nowrap">
        <thead>
          <tr>
            <th className={th}>Alimento</th>
            {(["07:00", "12:00", "16:00"] as const).map((f) => <th key={f} className={`${th} ${der}`}>{ETIQUETA_FRANJA[f]}</th>)}
            <th className={`${th} ${der}`}>Total día</th>
            <th className={`${th} ${der}`}>En unidad de compra</th>
            <th className={`${th} ${der}`}>En bodega</th>
          </tr>
        </thead>
        <tbody>
          {datos.alimentos.map((a) => (
            <tr key={a.alimento_id} className={a.falta ? "bg-red-50" : undefined}>
              <td className={`${td} font-semibold`}>{a.alimento.nombre}</td>
              {(["07:00", "12:00", "16:00"] as const).map((f) => <td key={f} className={`${td} ${der}`}>{textoDespacho(a.porTurno[f], a.alimento)}</td>)}
              <td className={`${td} ${der} font-bold`}>{textoDespacho(a.total, a.alimento)}</td>
              <td className={`${td} ${der}`}>{textoCompra(a.total, a.alimento)}</td>
              <td className={`${td} ${der} ${a.falta ? "font-bold text-red-700" : ""}`}>{a.existencia === null ? "—" : textoCompra(Math.max(0, a.existencia), a.alimento)}{a.falta ? " ⚠" : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2 className="mb-1 text-xs font-black uppercase">2. Por turno y categoría</h2>
      <div className="grid gap-3 sm:grid-cols-3 print:grid-cols-3">
        {datos.turnos.map((t) => (
          <table key={t.franja} className="w-full table-fixed border-collapse self-start text-xs uppercase leading-tight print:text-[10px]">
            <thead>
              <tr><th colSpan={3} className={`${th} text-center`}>{ETIQUETA_FRANJA[t.franja]}</th></tr>
              <tr><th className={`${th} w-[34%]`}>Categoría</th><th className={th}>Alimento</th><th className={`${th} ${der} w-[24%]`}>Cantidad</th></tr>
            </thead>
            <tbody>
              {t.lineas.map((l, i) => (
                <tr key={i} className={l.suplemento ? "bg-amber-50" : undefined}>
                  <td className={td}>{l.categoria}{l.suplemento ? " · SUPL." : ""}</td>
                  <td className={td}>{l.alimento.nombre}</td>
                  <td className={`${td} ${der} whitespace-nowrap`}>{textoDespacho(l.base, l.alimento)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </>
  );
}

function ConsumoDiario({ datos }: { datos: Awaited<ReturnType<typeof reporteConsumoDiario>> }) {
  if (datos.alimentos.length === 0) return <p>No hay dietas vigentes con ese alimento.</p>;
  const n = (v: number | null, max = 2) => (v === null ? "—" : formatearNumero(v, { max }));
  return (
    <>
      <p className="mb-3 text-xs text-ranch-marron/70">
        Según las dietas y suplementos vigentes hoy. El mes se calcula a 30 días. Total: <strong>{formatearCOP(datos.costoDia)} al día</strong> · {formatearCOP(datos.costoMes)} al mes.
      </p>
      <table className="w-full border-collapse text-xs uppercase leading-tight whitespace-nowrap">
        <thead>
          <tr>
            <th className={th}>Animal / grupo</th>
            <th className={th}>Categoría</th>
            <th className={`${th} ${der}`}>Cabezas</th>
            <th className={`${th} ${der}`}>Peso / día</th>
            <th className={`${th} ${der}`}>Unidad compra / día</th>
            <th className={`${th} ${der}`}>$ / día</th>
            <th className={`${th} ${der}`}>$ / mes</th>
          </tr>
        </thead>
        {datos.alimentos.map((a) => (
          <tbody key={a.alimento.id}>
            <tr className="bg-ranch-crema/60 font-bold">
              <td className={td} colSpan={3}>
                {a.alimento.nombre} · {a.lineas.length} {a.lineas.length === 1 ? "animal o grupo" : "animales o grupos"}
                <span className="ml-2 font-normal text-ranch-marron/60">
                  bodega {n(a.existencia)} {a.existencia === null ? "" : pluralizarUnidad(a.alimento.unidad_medida, a.existencia)}{a.autonomia !== null ? ` · alcanza ${a.autonomia} ${a.autonomia === 1 ? "día" : "días"}` : ""}
                </span>
              </td>
              <td className={`${td} ${der}`}>{n(a.pesoDia)} {a.unidadPeso}</td>
              <td className={`${td} ${der}`}>{a.compraDia === null ? "—" : `${n(a.compraDia)} ${pluralizarUnidad(a.alimento.unidad_medida, a.compraDia)}`}</td>
              <td className={`${td} ${der}`}>{formatearCOP(a.costoDia)}</td>
              <td className={`${td} ${der}`}>{formatearCOP(a.costoMes)}</td>
            </tr>
            {a.lineas.map((l, i) => (
              <tr key={i} className={l.suplemento ? "bg-amber-50" : undefined}>
                <td className={td}>{l.destino}{l.suplemento ? " · SUPL." : ""}</td>
                <td className={td}>{l.categoria}</td>
                <td className={`${td} ${der}`}>{formatearMiles(l.cabezas)}</td>
                <td className={`${td} ${der}`}>{n(l.pesoDia)} {a.unidadPeso}</td>
                <td className={`${td} ${der}`}>{l.compraDia === null ? "—" : n(l.compraDia, 3)}</td>
                <td className={`${td} ${der}`}>{formatearCOP(l.costoDia)}</td>
                <td className={`${td} ${der}`}>{formatearCOP(l.costoMes)}</td>
              </tr>
            ))}
          </tbody>
        ))}
        <tfoot>
          <tr className="font-black">
            <td className={td} colSpan={5}>TOTAL</td>
            <td className={`${td} ${der}`}>{formatearCOP(datos.costoDia)}</td>
            <td className={`${td} ${der}`}>{formatearCOP(datos.costoMes)}</td>
          </tr>
        </tfoot>
      </table>
    </>
  );
}

function EntregaJornalero({ datos }: { datos: Despacho }) {
  if (datos.alimentos.length === 0) return <p>No hay dietas vigentes para ese día.</p>;
  return (
    <div className="max-w-md text-base">
      <p className="mb-4 text-xl font-black">Día: {diaEntrega(datos.fecha)}</p>
      <table className="w-full border-collapse">
        <tbody>
          {datos.alimentos.map((a) => (
            <tr key={a.alimento_id} className="border-b border-ranch-marron/20">
              <td className="py-1.5 pr-4 font-semibold uppercase">{a.alimento.nombre}</td>
              <td className="py-1.5 text-right font-bold tabular-nums">{textoEntrega(a.total, a.alimento)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
