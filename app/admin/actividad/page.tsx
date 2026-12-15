import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaAMD, fechaBogota } from "@/lib/tiempo";
import { formatearMiles } from "@/lib/dinero/cop";
import { rangoDe } from "../reportes/periodo";
import FiltroPeriodo from "../reportes/FiltroPeriodo";
import FormularioFiltros from "../reportes/FormularioFiltros";
import Barras from "@/components/Barras";
import { resumirActividad, diasSinUso, ID_SISTEMA, type UsuarioInfo } from "@/lib/reportes/actividad";
import { actividadEntre, ultimoUsoPorUsuario } from "@/lib/reportes/actividad-bd";

export const dynamic = "force-dynamic";

// Uso de la app: quién la usa más, cuántos días, qué registra y en qué módulos.
export default async function ActividadPage({ searchParams }: { searchParams: Promise<{ anio?: string; mes?: string; fecha?: string; dia?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "administrador")) return <main className="p-6">Solo el administrador.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const periodo = rangoDe({ fecha: sp.fecha, anio: sp.anio, mes: sp.mes, dia: sp.dia }, hoy);

  const [filas, usuarios, ultimoUso] = await Promise.all([
    actividadEntre(periodo.inicio, periodo.fin),
    prisma.usuario.findMany({ select: { id: true, nombre: true, rol: true, ultimo_ingreso: true, activo: true, perfil: { select: { nombre: true } } } }),
    ultimoUsoPorUsuario(),
  ]);
  // Días sin usar la app (de toda la historia, no solo del período): lo último que hizo o su último ingreso.
  const sinUsar = new Map(usuarios.map((u) => [u.id, diasSinUso(hoy, ultimoUso.get(u.id), u.ultimo_ingreso ? fechaBogota(u.ultimo_ingreso) : null)]));
  const colorDias = (d: number | null) => (d === null || d >= 30 ? "text-red-700 font-bold" : d >= 7 ? "text-amber-700 font-semibold" : "text-ranch-verde");
  const textoDias = (d: number | null) => (d === null ? "Nunca" : d === 0 ? "Hoy" : d === 1 ? "Ayer" : `${d} días`);
  const porDias = usuarios.filter((u) => u.activo).sort((a, b) => (sinUsar.get(b.id) ?? 99999) - (sinUsar.get(a.id) ?? 99999));
  const info = new Map<string, UsuarioInfo>(usuarios.map((u) => [u.id, { nombre: u.nombre, rol: u.rol, ultimo_ingreso: u.ultimo_ingreso?.toISOString() ?? null }]));
  const r = resumirActividad(filas, info);
  // Ordenados por días activo en el período (y, a igual días, por lo que hicieron).
  const personas = r.usuarios.filter((u) => u.id !== ID_SISTEMA).sort((a, b) => b.diasActivos - a.diasActivos || b.total - a.total);
  const sistema = r.usuarios.find((u) => u.id === ID_SISTEMA);
  const sinUso = usuarios.filter((u) => u.activo && !personas.some((p) => p.id === u.id));
  const perfilDe = new Map(usuarios.map((u) => [u.id, u.perfil?.nombre ?? null]));
  const card = "rounded-2xl border-2 border-ranch-marron/15 bg-white";
  const fecha = fechaAMD;

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Uso de la app</h1>
        <Link href="/admin/actividad/trazabilidad" className="rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-sm font-semibold text-ranch-marron">🧾 Ver trazabilidad</Link>
      </div>
      <p className="mb-3 text-sm text-ranch-marron/60">Quién usa la app y para qué. <b>Registros</b>: lo que cada uno crea (ventas, caja, granja, equipos…). <b>Cambios</b>: ediciones, anulaciones, cierres y cargas. <b>Ingresos</b>: veces que entró (se cuentan desde el 30/11/2026).</p>
      <FormularioFiltros className="mb-4 flex flex-wrap gap-2 text-sm"><FiltroPeriodo anio={periodo.anio} mes={periodo.mes} fecha={periodo.fecha} hoy={hoy} /></FormularioFiltros>
      <p className="mb-2 text-sm capitalize text-ranch-marron/60">{periodo.etiqueta}</p>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([["Usuarios que la usaron", personas.length], ["Registros", r.totalRegistros], ["Cambios", r.totalCambios], ["Ingresos", r.totalIngresos]] as [string, number][]).map(([l, v]) => (
          <div key={l} className={`${card} p-3`}><p className="text-xs uppercase text-ranch-marron/60">{l}</p><p className="text-2xl font-black text-ranch-marron">{formatearMiles(v)}</p></div>
        ))}
      </div>

      <h2 className="mb-2 font-bold text-ranch-marron">Los que más la usan</h2>
      <div className={`${card} mb-5 overflow-x-auto`}>
        <table className="w-full text-xs uppercase leading-tight whitespace-nowrap">
          <thead>
            <tr className="border-b border-ranch-marron/15 text-left text-xs uppercase text-ranch-marron/50">
              <th className="px-3 py-1">#</th><th className="px-3 py-1">Usuario</th><th className="px-3 py-1">Perfil</th><th className="px-3 py-1 text-right">Registros</th><th className="px-3 py-1 text-right">Cambios</th>
              <th className="px-3 py-1 text-right">Días activo</th><th className="px-3 py-1">En qué la usa</th><th className="px-3 py-1">Último ingreso</th><th className="px-3 py-1 text-right">Días sin usar</th>
            </tr>
          </thead>
          <tbody>
            {!personas.length && <tr><td colSpan={9} className="px-3 py-6 text-center text-ranch-marron/50 normal-case">Nadie registró nada en el período.</td></tr>}
            {personas.map((u, i) => (
              <tr key={u.id} className="border-b border-ranch-marron/10 align-top">
                <td className="px-3 py-0.5 font-bold text-ranch-marron/60">{i + 1}</td>
                <td className="whitespace-nowrap px-3 py-0.5">
                  <Link href={`/admin/actividad/trazabilidad?usuario=${u.id}`} className="font-bold text-ranch-marron hover:underline">{u.nombre}</Link>
                </td>
                <td className="whitespace-nowrap px-3 py-0.5 text-xs uppercase">
                  {perfilDe.get(u.id) ?? "—"}
                  <span className="ml-2 normal-case text-ranch-marron/50">nivel {u.rol}</span>
                </td>
                <td className="px-3 py-0.5 text-right tabular-nums font-semibold">{formatearMiles(u.registros)}</td>
                <td className="px-3 py-0.5 text-right tabular-nums">{formatearMiles(u.cambios)}</td>
                <td className="px-3 py-0.5 text-right tabular-nums">{u.diasActivos}</td>
                <td className="px-3 py-0.5 text-xs text-ranch-marron/70">{u.porModulo.slice(0, 3).map((m) => `${m.modulo} (${formatearMiles(m.n)})`).join(" · ") || "Solo cambios"}</td>
                <td className="whitespace-nowrap px-3 py-0.5 text-xs tabular-nums">{fecha(u.ultimoIngreso)}</td>
                <td className={`px-3 py-0.5 text-right text-xs ${colorDias(sinUsar.get(u.id) ?? null)}`}>{textoDias(sinUsar.get(u.id) ?? null)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mb-1 font-bold text-ranch-marron">Días sin usar la app</h2>
      <p className="mb-2 text-xs text-ranch-marron/60">Todos los usuarios activos, desde lo último que hicieron o su último ingreso hasta hoy. En verde, menos de 7 días; en ámbar, 7 a 29; en rojo, 30 o más o nunca.</p>
      <div className={`${card} mb-5 grid gap-x-6 p-3 text-sm sm:grid-cols-2`}>
        {porDias.map((u) => (
          <div key={u.id} className="flex justify-between gap-2 border-b border-ranch-marron/10 py-1.5">
            <span>{u.nombre} <span className="text-xs text-ranch-marron/50">· {u.perfil?.nombre ?? u.rol}</span></span>
            <span className={`whitespace-nowrap ${colorDias(sinUsar.get(u.id) ?? null)}`}>{textoDias(sinUsar.get(u.id) ?? null)}</span>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={`${card} p-4`}>
          <h2 className="mb-3 font-bold text-ranch-marron">Registros por módulo</h2>
          <Barras datos={r.porModulo.map((m) => ({ etiqueta: m.modulo, valor: m.n }))} vacio="Sin registros." formato="numero" />
        </section>
        <section className={`${card} p-4`}>
          <h2 className="mb-3 font-bold text-ranch-marron">Actividad por día</h2>
          <Barras datos={r.porDia.map((d) => ({ etiqueta: fecha(d.dia), valor: d.n }))} vacio="Sin actividad." formato="numero" />
        </section>
      </div>

      <div className="mt-4 text-xs text-ranch-marron/60">
        {sistema && <p>Además, {formatearMiles(sistema.registros + sistema.cambios)} registros los hizo el sistema (alimentación automática y cargas de archivos).</p>}
        {sinUso.length > 0 && <p>Sin uso en el período: {sinUso.map((u) => u.nombre).join(", ")}.</p>}
      </div>
    </main>
  );
}
