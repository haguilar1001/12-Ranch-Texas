import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { formatearMiles } from "@/lib/dinero/cop";
import { resumenCambio } from "@/lib/reportes/actividad";

export const dynamic = "force-dynamic";

const POR_PAGINA = 200;
const NOMBRE_ENTIDAD: Record<string, string> = {
  sesion: "Ingreso a la app", venta: "Venta", turno_caja: "Turno de caja", movimiento_caja: "Movimiento de caja", tarifa: "Tarifa",
  tipo_visitante: "Tipo de visitante", motivo_cortesia: "Motivo de cortesía", autorizador_cortesia: "Autorizador de cortesía", usuario: "Usuario",
  alimentacion: "Alimentación", animal: "Animal", recinto: "Recinto", racion: "Ración", alimento: "Alimento", alimentos: "Alimentos",
  equipo: "Equipo", categoria_equipo: "Grupo de equipos", mantenimiento_equipo: "Mantenimiento", reporte_falla: "Reporte de falla",
  solicitud_vehiculo: "Solicitud de vehículo", solicitante_vehiculo: "Solicitante de vehículo", archivo_cargado: "Archivo cargado",
  gasto: "Gasto", venta_otra: "Venta fuera de taquilla", proveedor: "Proveedor", proveedores: "Proveedores", materia_prima: "Materia prima",
  insumo_granja: "Insumo de granja", insumos: "Insumos", movimiento_insumo: "Movimiento de insumo", fumigacion: "Fumigación",
  tratamiento: "Tratamiento", producto_granja: "Producto de granja", movimiento_producto: "Producción / venta de granja", granja: "Granja",
};
const nombreEntidad = (e: string) => NOMBRE_ENTIDAD[e] ?? e.replace(/_/g, " ");

// Trazabilidad: qué se hizo, quién, cuándo y qué cambió (cada evento de la auditoría).
export default async function TrazabilidadAppPage({ searchParams }: {
  searchParams: Promise<{ usuario?: string; entidad?: string; accion?: string; desde?: string; hasta?: string; pagina?: string }>;
}) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "administrador")) return <main className="p-6">Solo el administrador.</main>;
  const hoy = fechaBogota();
  const q = await searchParams;
  const fecha = (t?: string) => (t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null);
  const desde = fecha(q.desde) ?? `${hoy.slice(0, 7)}-01`;
  const hasta = fecha(q.hasta) ?? hoy;
  const pagina = Math.max(1, parseInt(q.pagina ?? "1", 10) || 1);

  const where = {
    creado_en: { gte: new Date(`${desde}T00:00:00-05:00`), lt: new Date(new Date(`${hasta}T00:00:00-05:00`).getTime() + 86400000) },
    ...(q.usuario ? { usuario_id: q.usuario === "sistema" ? null : q.usuario } : {}),
    ...(q.entidad ? { entidad: q.entidad } : {}),
    ...(q.accion ? { accion: q.accion } : {}),
  };
  const [eventos, total, usuarios, entidades, acciones] = await Promise.all([
    prisma.logAuditoria.findMany({ where, orderBy: { creado_en: "desc" }, skip: (pagina - 1) * POR_PAGINA, take: POR_PAGINA }),
    prisma.logAuditoria.count({ where }),
    prisma.usuario.findMany({ select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
    prisma.logAuditoria.findMany({ distinct: ["entidad"], select: { entidad: true }, orderBy: { entidad: "asc" } }),
    prisma.logAuditoria.findMany({ distinct: ["accion"], select: { accion: true }, orderBy: { accion: "asc" } }),
  ]);
  const nombre = new Map(usuarios.map((u) => [u.id, u.nombre]));
  const hora = (d: Date) => d.toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
  const input = "rounded-lg border border-ranch-marron/30 px-3 py-2 text-sm";
  const paginas = Math.ceil(total / POR_PAGINA);
  const enlace = (p: number) => `?${new URLSearchParams({ ...Object.fromEntries(Object.entries(q).filter(([, v]) => v) as [string, string][]), pagina: String(p) })}`;

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Trazabilidad de la app</h1>
        <Link href="/admin/actividad" className="rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-sm font-semibold text-ranch-marron">📈 Uso de la app</Link>
      </div>
      <p className="mb-3 text-sm text-ranch-marron/60">Cada cambio importante queda aquí: quién lo hizo, cuándo, sobre qué y qué cambió (antes → después). Nada se borra.</p>

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <label className="text-xs text-ranch-marron/70">Usuario<br />
          <select name="usuario" defaultValue={q.usuario ?? ""} className={input}>
            <option value="">Todos</option><option value="sistema">Sistema (automático)</option>
            {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
          </select>
        </label>
        <label className="text-xs text-ranch-marron/70">Sobre qué<br />
          <select name="entidad" defaultValue={q.entidad ?? ""} className={input}>
            <option value="">Todo</option>{entidades.map((e) => <option key={e.entidad} value={e.entidad}>{nombreEntidad(e.entidad)}</option>)}
          </select>
        </label>
        <label className="text-xs text-ranch-marron/70">Acción<br />
          <select name="accion" defaultValue={q.accion ?? ""} className={input}>
            <option value="">Todas</option>{acciones.map((a) => <option key={a.accion} value={a.accion}>{a.accion.replace(/_/g, " ")}</option>)}
          </select>
        </label>
        <label className="text-xs text-ranch-marron/70">Desde<br /><input type="date" name="desde" defaultValue={desde} max={hoy} className={input} /></label>
        <label className="text-xs text-ranch-marron/70">Hasta<br /><input type="date" name="hasta" defaultValue={hasta} max={hoy} className={input} /></label>
        <button className="rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema">Ver</button>
      </form>

      <p className="mb-2 text-sm text-ranch-marron/60">{formatearMiles(total)} evento(s){paginas > 1 ? ` · página ${pagina} de ${paginas}` : ""}</p>
      <div className="overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-ranch-marron/15 text-left text-xs uppercase text-ranch-marron/50">
              <th className="px-3 py-2">Cuándo</th><th className="px-3 py-2">Quién</th><th className="px-3 py-2">Sobre qué</th><th className="px-3 py-2">Acción</th><th className="px-3 py-2">Qué cambió</th>
            </tr>
          </thead>
          <tbody>
            {!eventos.length && <tr><td colSpan={5} className="px-3 py-6 text-center text-ranch-marron/50">No hay eventos con esos filtros.</td></tr>}
            {eventos.map((e) => {
              const cambio = resumenCambio(e.datos_antes, e.datos_despues);
              return (
                <tr key={e.id} className="border-b border-ranch-marron/10 align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{hora(e.creado_en)}</td>
                  <td className="px-3 py-2">{e.usuario_id ? nombre.get(e.usuario_id) ?? "Usuario borrado" : <span className="text-ranch-marron/50">Sistema</span>}</td>
                  <td className="px-3 py-2">{nombreEntidad(e.entidad)}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${/anul|desactiv|cancel/.test(e.accion) ? "bg-red-100 text-red-700" : "bg-ranch-crema text-ranch-marron"}`}>{e.accion.replace(/_/g, " ")}</span></td>
                  <td className="px-3 py-2 text-xs text-ranch-marron/70">
                    {cambio || "—"}
                    {(e.datos_antes || e.datos_despues) && (
                      <details className="mt-1"><summary className="cursor-pointer text-ranch-marron/50">Detalle</summary>
                        <pre className="mt-1 max-w-xl overflow-x-auto whitespace-pre-wrap rounded bg-ranch-crema/40 p-2 text-[11px]">{JSON.stringify({ antes: e.datos_antes ?? undefined, despues: e.datos_despues ?? undefined }, null, 1)}</pre>
                      </details>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {paginas > 1 && (
        <div className="mt-3 flex gap-2 text-sm">
          {pagina > 1 && <Link href={enlace(pagina - 1)} className="underline">← Más recientes</Link>}
          {pagina < paginas && <Link href={enlace(pagina + 1)} className="underline">Más antiguos →</Link>}
        </div>
      )}
    </main>
  );
}
