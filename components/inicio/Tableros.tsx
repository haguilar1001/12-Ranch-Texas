import Link from "next/link";
import type { ReactNode } from "react";
import { formatearCOP, formatearMiles } from "@/lib/dinero/cop";
import { formatearCantidad } from "@/lib/granja/insumos";
import { BarrasAnioVsAnterior, BarrasH, BarraEstados } from "@/components/graficos";
import { tableroTaquilla, tableroVentas, tableroEgresos, tableroEquipos, tableroGranja } from "@/lib/inicio-tableros";
import { fechaAMD } from "@/lib/tiempo";

// Pestañas del Inicio (server components). Cada una trae sus datos.

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const card = "min-w-0 rounded-2xl border-2 border-ranch-marron/15 bg-white p-4 shadow-sm";
const fechaCorta = (f: string) => fechaAMD(f);

function Kpi({ titulo, valor, sub, alerta }: { titulo: string; valor: string; sub?: ReactNode; alerta?: boolean }) {
  return (
    <div className={`rounded-2xl border-2 bg-white p-4 shadow-sm ${alerta ? "border-red-300" : "border-ranch-marron/15"}`}>
      <p className="text-xs uppercase tracking-wide text-ranch-marron/50">{titulo}</p>
      <p className={`mt-1 text-2xl font-black tabular-nums ${alerta ? "text-red-600" : "text-ranch-marron"}`}>{valor}</p>
      {sub && <div className="mt-0.5 text-xs text-ranch-marron/60">{sub}</div>}
    </div>
  );
}
function Tarjeta({ titulo, enlace, children }: { titulo: string; enlace?: { href: string; texto: string }; children: ReactNode }) {
  return (
    <section className={card}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="font-bold text-ranch-marron">{titulo}</h2>
        {enlace && <Link href={enlace.href} className="shrink-0 text-xs text-ranch-marron/60 underline hover:text-ranch-marron">{enlace.texto}</Link>}
      </div>
      {children}
    </section>
  );
}
const Vacio = ({ t }: { t: string }) => <p className="text-sm text-ranch-marron/40">{t}</p>;

// ------------------------------------------------------------------ Taquilla

export async function TableroTaquilla() {
  const d = await tableroTaquilla();
  const v = d.ventas;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Ingreso de hoy" valor={formatearCOP(v.ingreso)} sub={`${formatearMiles(v.numVentas)} ventas`} />
        <Kpi titulo="Entradas de hoy" valor={formatearMiles(v.asistentes)} sub={`${formatearMiles(v.personasCortesia)} por cortesía`} />
        <Kpi titulo="Ticket promedio" valor={formatearCOP(v.ticketPromedio)} sub="por entrada" />
        <Kpi titulo="Egresos de caja hoy" valor={formatearCOP(d.egresosCaja.total)} sub={`${d.egresosCaja.n} comprobante(s)`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Tarjeta titulo="Cajas abiertas" enlace={{ href: "/admin/cajas", texto: "Estado de las cajas" }}>
          {d.turnos.length ? (
            <ul className="divide-y divide-ranch-marron/10 text-xs uppercase leading-tight">
              {d.turnos.map((t, i) => (
                <li key={i} className="flex items-center justify-between gap-2 whitespace-nowrap py-0.5">
                  <span className="flex min-w-0 items-center"><b>{t.caja}</b><span title={t.cajero} className="ml-2 max-w-[10rem] truncate text-[10px] text-ranch-marron/60">{t.cajero}</span></span>
                  <span className="text-right text-[10px] text-ranch-marron/60">{t.ventas} ventas · desde {new Date(t.desde).toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" })}</span>
                </li>
              ))}
            </ul>
          ) : <Vacio t="No hay cajas abiertas." />}
        </Tarjeta>
        <Tarjeta titulo="Por tipo de visitante">
          {v.porTipo.length ? <BarrasH filas={v.porTipo.map((t) => ({ nombre: t.tipo, valor: t.total }))} /> : <Vacio t="Sin ventas hoy." />}
        </Tarjeta>
        <Tarjeta titulo="Por medio de pago" enlace={{ href: "/admin/reportes/cierre", texto: "Cierre del día" }}>
          {v.porMedio.length ? <BarrasH filas={v.porMedio.map((m) => ({ nombre: m.medio, valor: m.total }))} /> : <Vacio t="Sin ventas hoy." />}
        </Tarjeta>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Ventas

export async function TableroVentas() {
  const d = await tableroVentas();
  const total = d.taquilla.ingreso + d.otras.total;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo={`Ventas de ${MESES[d.mes - 1]}`} valor={formatearCOP(total)} sub={`Taquilla ${formatearCOP(d.taquilla.ingreso)} · fuera de taquilla ${formatearCOP(d.otras.total)}`} />
        <Kpi titulo="Entradas del mes" valor={formatearMiles(d.taquilla.asistentes)} sub={`Ticket ${formatearCOP(d.taquilla.ticketPromedio)} por entrada`} />
        <Kpi titulo={`Ventas ${d.anio}`} valor={formatearCOP(d.comp.totalActual)} sub={d.comp.periodo ? `${d.comp.periodo}` : undefined} />
        <Kpi titulo="% cortesías del mes" valor={`${d.taquilla.pctCortesias.toLocaleString("es-CO", { maximumFractionDigits: 1 })}%`} sub={formatearCOP(d.taquilla.valorNoCobrado)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Tarjeta titulo={`${d.anio} contra ${d.anio - 1}, mes a mes`} enlace={{ href: "/admin/reportes/comparativo", texto: "Comparativo" }}>
            <BarrasAnioVsAnterior meses={d.comp.meses} anio={d.anio} mesEnCurso={d.mes} />
          </Tarjeta>
        </div>
        <Tarjeta titulo={`Por producto en ${MESES[d.mes - 1]}`} enlace={{ href: "/admin/reportes/venta-productos", texto: "Por producto y mes" }}>
          {d.porProducto.length ? <BarrasH filas={d.porProducto.map((p) => ({ nombre: p.producto, valor: p.valor }))} /> : <Vacio t="Sin ventas este mes." />}
        </Tarjeta>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Egresos

export async function TableroEgresos() {
  const d = await tableroEgresos();
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Egresos del parque (mes)" valor={formatearCOP(d.total)} sub={`${d.n} registro(s) · granja aparte ${formatearCOP(d.granja)}`} />
        <Kpi titulo="Recaudos de caja (mes)" valor={formatearCOP(d.recaudos.total)} sub={`${d.recaudos.n} entregas de efectivo · no son gasto`} />
        <Kpi titulo="Por pagar (saldo)" valor={formatearCOP(d.pendientes.total)} sub={`${d.pendientes.n} factura(s) pendientes`} alerta={d.pendientes.n > 0} />
        <Kpi titulo="Rubro más alto" valor={d.porGrupo[0] ? formatearCOP(d.porGrupo[0].valor) : "—"} sub={d.porGrupo[0]?.grupo ?? "Sin egresos"} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {d.sinClasificar.n > 0 && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 lg:col-span-2">
            ⚠ {d.sinClasificar.n} egreso(s) de caja sin clasificar por {formatearCOP(d.sinClasificar.total)}. <Link href="/admin/egresos/caja?ver=sin" className="font-semibold underline">Clasificarlos</Link>
          </p>
        )}
        <Tarjeta titulo="En qué se gasta (por grupo)" enlace={{ href: "/admin/egresos", texto: "Egresos del mes" }}>
          {d.porGrupo.length ? <BarrasH filas={d.porGrupo.map((g) => ({ nombre: g.grupo, valor: g.valor }))} top={8} /> : <Vacio t="No hay egresos registrados este mes." />}
        </Tarjeta>
        <Tarjeta titulo="Últimos egresos" enlace={{ href: "/admin/gastos", texto: "Registrar egresos" }}>
          {d.ultimos.length ? (
            <ul className="divide-y divide-ranch-marron/10 text-xs uppercase leading-tight">
              {d.ultimos.map((g) => (
                <li key={g.id} className="flex items-center justify-between gap-2 whitespace-nowrap py-0.5">
                  <span className="flex min-w-0 items-center"><span className="shrink-0 text-[10px] text-ranch-marron/60">{fechaCorta(g.fecha)}{g.origen === "caja" ? " · caja" : ""}</span><span className="mx-1">·</span><span title={g.descripcion} className="max-w-[12rem] truncate">{g.descripcion}</span>{g.proveedor && <span title={g.proveedor} className="ml-2 max-w-[8rem] truncate text-[10px] text-ranch-marron/50">{g.proveedor}</span>}</span>
                  <span className="shrink-0 text-right tabular-nums"><b>{formatearCOP(g.total)}</b>{g.estado === "pendiente" && <span className="ml-2 text-[10px] text-amber-700">por pagar</span>}</span>
                </li>
              ))}
            </ul>
          ) : <Vacio t="Sin egresos este mes." />}
        </Tarjeta>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Equipos

export async function TableroEquipos() {
  const d = await tableroEquipos();
  const e = d.porEstado;
  const COLOR = { critica: "bg-red-100 text-red-700", alta: "bg-orange-100 text-orange-700", media: "bg-amber-100 text-amber-800", baja: "bg-ranch-crema text-ranch-marron" } as Record<string, string>;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Operativos" valor={formatearMiles(e.operativo ?? 0)} />
        <Kpi titulo="En mantenimiento" valor={formatearMiles(e.en_mantenimiento ?? 0)} />
        <Kpi titulo="Fuera de servicio" valor={formatearMiles(e.fuera_servicio ?? 0)} alerta={(e.fuera_servicio ?? 0) > 0} />
        <Kpi titulo="Fallas por atender" valor={formatearMiles(d.fallas.length)} alerta={d.fallas.some((f) => f.prioridad === "critica" || f.detenido)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Tarjeta titulo="Fallas abiertas" enlace={{ href: "/admin/equipos/mantenimiento", texto: "Tablero de mantenimiento" }}>
          {d.fallas.length ? (
            <ul className="divide-y divide-ranch-marron/10 text-xs uppercase leading-tight">
              {d.fallas.map((f) => {
                const detalle = `${fechaCorta(f.fecha)} · ${f.descripcion}${f.estado === "en_atencion" ? " · en reparación" : ""}`;
                return (
                  <li key={f.id} className="flex items-center whitespace-nowrap py-0.5">
                    <span className={`mr-1 shrink-0 rounded-full px-2 py-0 text-[10px] font-bold ${COLOR[f.prioridad] ?? ""}`}>{f.prioridad.toUpperCase()}</span>
                    <b className="shrink-0">{f.equipo}</b>{f.detenido && <span className="ml-1 shrink-0 text-[10px] font-bold text-red-700">DETENIDO</span>}
                    <span title={detalle} className="ml-2 min-w-0 flex-1 truncate text-[10px] text-ranch-marron/60">{detalle}</span>
                  </li>
                );
              })}
            </ul>
          ) : <Vacio t="Sin fallas pendientes." />}
        </Tarjeta>
        <Tarjeta titulo="Alertas de mantenimiento">
          <BarraEstados partes={[
            { nombre: "Operativos", valor: e.operativo ?? 0, color: "bg-ranch-verde" },
            { nombre: "En mantenimiento", valor: e.en_mantenimiento ?? 0, color: "bg-amber-500" },
            { nombre: "Fuera de servicio", valor: e.fuera_servicio ?? 0, color: "bg-red-500" },
          ]} />
          {d.alertas.length ? (
            <ul className="mt-3 divide-y divide-ranch-marron/10 text-xs uppercase leading-tight">
              {d.alertas.map((a, i) => (
                <li key={i} className="flex items-center whitespace-nowrap py-0.5"><Link href={a.href} className="shrink-0 hover:underline"><b>{a.titulo}</b></Link><span title={a.detalle} className="ml-2 min-w-0 flex-1 truncate text-[10px] text-ranch-marron/60">{a.detalle}</span></li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-ranch-marron/40">Todo al día.</p>}
        </Tarjeta>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Granja

export async function TableroGranja() {
  const d = await tableroGranja();
  const a = d.porEstado;
  const huevos = d.productos.find((p) => p.nombre === "HUEVOS");
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Animales" valor={formatearMiles((a.activo ?? 0) + (a.enfermo ?? 0) + (a.cuarentena ?? 0))} sub={`${a.enfermo ?? 0} enfermo(s) · ${a.cuarentena ?? 0} en cuarentena`} alerta={(a.enfermo ?? 0) > 0} />
        <Kpi titulo="Huevos en existencia" valor={huevos ? formatearMiles(huevos.existencia) : "—"} sub={huevos ? `Este mes: ${formatearMiles(huevos.producidoMes)} producidos · ${formatearMiles(huevos.vendidoMes)} vendidos · ${formatearMiles(huevos.donadoMes)} donados` : undefined} />
        <Kpi titulo="Ventas de la granja (mes)" valor={formatearCOP(d.ventasGranjaMes)} sub="No suman a las ventas del parque" />
        <Kpi titulo="Tratamientos en curso" valor={formatearMiles(d.tratamientos.length)} sub={`${d.fumigacionesMes} fumigación(es) este mes`} alerta={d.tratamientos.some((t) => t.proxima && t.proxima <= d.hoy)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {d.sinDieta.length > 0 && (
          <Tarjeta titulo={`⚠ Animales sin dieta (${d.sinDieta.length})`} enlace={{ href: `/admin/granja/dietas?categoria=${d.sinDieta[0].categoria_id}`, texto: "Cuadro de dietas" }}>
            <ul className="divide-y divide-ranch-marron/10 text-xs uppercase leading-tight">
              {d.sinDieta.slice(0, 12).map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-2 whitespace-nowrap py-0.5">
                  <a href={`/admin/granja/dietas?categoria=${x.categoria_id}`} className="truncate font-semibold text-red-700 hover:underline" title={x.nombre}>{x.nombre}</a>
                  <span className="text-[10px] text-ranch-marron/50">{x.categoria}</span>
                </li>
              ))}
            </ul>
            {d.sinDieta.length > 12 && <p className="mt-1 text-[10px] text-ranch-marron/50">y {d.sinDieta.length - 12} más…</p>}
          </Tarjeta>
        )}
        <Tarjeta titulo="Alimento: para cuántos días alcanza" enlace={{ href: "/admin/animales?tab=alimentos", texto: "Alimentos" }}>
          {d.autonomia.length ? (
            <ul className="divide-y divide-ranch-marron/10 text-xs uppercase leading-tight">
              {d.autonomia.map((x) => (
                <li key={x.nombre} className="flex items-center justify-between gap-2 whitespace-nowrap py-0.5">
                  <span className="flex min-w-0 items-center"><span title={x.nombre} className="truncate">{x.nombre}</span><span className="ml-2 shrink-0 text-[10px] normal-case text-ranch-marron/50">{x.existencia}</span></span>
                  <b className={x.dias <= 1 ? "text-red-700" : x.dias <= 3 ? "text-amber-700" : "text-ranch-verde"}>{x.dias === 0 ? "Agotado" : `${x.dias} día${x.dias === 1 ? "" : "s"}`}</b>
                </li>
              ))}
            </ul>
          ) : <Vacio t="Sin dietas activas." />}
        </Tarjeta>
        <Tarjeta titulo="Insumos y medicamentos" enlace={{ href: "/admin/granja/insumos", texto: "Ver insumos" }}>
          <p className="text-sm"><b className="text-red-700">{d.insumos.agotados}</b> agotado(s) · <b className="text-amber-700">{d.insumos.bajos}</b> con stock bajo</p>
          {d.insumos.lista.length > 0 && <p className="mt-1 text-xs text-ranch-marron/60">{d.insumos.lista.join(" · ")}</p>}
          <div className="mt-3">
            <BarraEstados partes={[
              { nombre: "Sanos", valor: a.activo ?? 0, color: "bg-ranch-verde" },
              { nombre: "Enfermos", valor: a.enfermo ?? 0, color: "bg-amber-500" },
              { nombre: "Cuarentena", valor: a.cuarentena ?? 0, color: "bg-orange-500" },
            ]} />
          </div>
        </Tarjeta>
        <Tarjeta titulo="Tratamientos en curso" enlace={{ href: "/admin/granja/tratamientos", texto: "Tratamientos" }}>
          {d.tratamientos.length ? (
            <ul className="divide-y divide-ranch-marron/10 text-xs uppercase leading-tight">
              {d.tratamientos.map((t) => (
                <li key={t.id} className="flex items-center whitespace-nowrap py-0.5"><Link href={`/admin/granja/tratamientos/${t.id}`} className="shrink-0 font-bold hover:underline">{t.animal}</Link>
                  <span title={t.diagnostico} className="ml-2 min-w-0 flex-1 truncate text-[10px] text-ranch-marron/60">{t.diagnostico}{t.proxima && <b className={t.proxima <= d.hoy ? " text-red-700" : ""}> · revisión {fechaCorta(t.proxima)}</b>}</span></li>
              ))}
            </ul>
          ) : <Vacio t="Ningún animal en tratamiento." />}
          {d.productos.filter((p) => p.nombre !== "HUEVOS").length > 0 && (
            <p className="mt-3 text-xs text-ranch-marron/60">{d.productos.filter((p) => p.nombre !== "HUEVOS").map((p) => `${p.nombre}: ${formatearCantidad(p.existencia, p.unidad)}`).join(" · ")}</p>
          )}
        </Tarjeta>
      </div>
    </>
  );
}
