import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { formatearCOP } from "@/lib/dinero/cop";
import { TIPOS_CUENTA } from "@/lib/tesoreria/tesoreria";
import { cuentasConSaldo, recaudosPorRecibir, ventasElectronicasPorRecibir } from "@/lib/tesoreria/tesoreria-bd";
import CuentasClient from "./CuentasClient";
import AlertaPagos from "@/components/AlertaPagos";

export const dynamic = "force-dynamic";

// Tesorería: cuánta plata hay y dónde (caja general, bancos, billeteras, caja menor).
export default async function TesoreriaPage() {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const admin = tieneRol(s.rol, "administrador");

  const [cuentas, recaudos, ventas, medios] = await Promise.all([
    cuentasConSaldo(),
    recaudosPorRecibir(),
    ventasElectronicasPorRecibir(),
    prisma.medioPago.findMany({ where: { activo: true }, orderBy: { orden: "asc" }, select: { id: true, nombre: true, icono: true, es_efectivo: true, afecta_recaudo: true, cuenta_tesoreria_id: true } }),
  ]);
  const activas = cuentas.filter((c) => c.activo);
  const total = activas.reduce((t, c) => t + c.saldo, 0);
  const porRecibir = recaudos.reduce((t, r) => t + r.monto, 0) + ventas.reduce((t, v) => t + v.vendido, 0);
  const icono = (t: string) => TIPOS_CUENTA.find((x) => x.id === t)?.icono ?? "💰";

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <h1 className="text-3xl font-black text-ranch-marron">Tesorería</h1>
      <p className="mb-4 text-sm text-ranch-marron/60">Dónde está la plata del parque fuera de las taquillas. El saldo lo calcula la app: saldo inicial + ingresos − egresos.</p>
      <AlertaPagos className="mb-4" />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-ranch-marron p-4 text-ranch-crema">
          <p className="text-xs uppercase opacity-70">Disponible en cuentas</p>
          <p className="text-3xl font-black">{formatearCOP(total)}</p>
          <p className="text-xs opacity-70">{activas.length} cuenta(s) activa(s)</p>
        </div>
        <Link href="/admin/tesoreria/recibir" className={`rounded-2xl border-2 p-4 ${porRecibir ? "border-amber-300 bg-amber-50 hover:bg-amber-100" : "border-ranch-marron/15 bg-white"}`}>
          <p className="text-xs uppercase text-ranch-marron/60">Por recibir de la taquilla</p>
          <p className="text-3xl font-black text-ranch-marron">{formatearCOP(porRecibir)}</p>
          <p className="text-xs text-ranch-marron/60">{recaudos.length} recaudo(s) en efectivo · {ventas.length} día(s) de ventas electrónicas →</p>
        </Link>
        <Link href="/admin/tesoreria/movimientos" className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4 hover:bg-ranch-crema/40">
          <p className="text-xs uppercase text-ranch-marron/60">Movimientos</p>
          <p className="text-lg font-bold text-ranch-marron">Extractos, ingresos, egresos y traslados →</p>
        </Link>
      </div>

      {!activas.length && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Todavía no hay cuentas. {admin ? "Créalas abajo: caja general, cada cuenta de banco, Nequi/Daviplata y la caja menor, con su saldo a una fecha." : "Pídele a un administrador que las cree."}
        </p>
      )}

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {activas.map((c) => (
          <Link key={c.id} href={`/admin/tesoreria/movimientos?cuenta=${c.id}`} className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4 hover:border-ranch-dorado">
            <div className="flex items-center gap-2">
              <span className="text-2xl">{icono(c.tipo)}</span>
              <div className="min-w-0">
                <p className="truncate font-bold text-ranch-marron">{c.nombre}</p>
                <p className="text-xs text-ranch-marron/50">{[c.entidad, c.numero].filter(Boolean).join(" · ") || TIPOS_CUENTA.find((t) => t.id === c.tipo)?.label}</p>
              </div>
            </div>
            <p className={`mt-2 text-2xl font-black ${c.saldo < 0 ? "text-red-700" : "text-ranch-marron"}`}>{formatearCOP(c.saldo)}</p>
            {c.fondoFijo ? <p className="text-xs text-ranch-marron/60">Fondo fijo {formatearCOP(c.fondoFijo)} · por reembolsar {formatearCOP(Math.max(0, c.fondoFijo - c.saldo))}</p> : null}
            {c.medios.length > 0 && <p className="mt-1 text-xs text-ranch-marron/50">Recibe: {c.medios.join(", ")}</p>}
          </Link>
        ))}
      </div>

      {admin && (
        <CuentasClient
          hoy={fechaBogota()}
          cuentas={cuentas.map((c) => ({ id: c.id, nombre: c.nombre, tipo: c.tipo, entidad: c.entidad, numero: c.numero, saldoInicial: c.saldoInicial, fechaInicial: c.fechaInicial, fondoFijo: c.fondoFijo, observaciones: c.observaciones, orden: c.orden, activo: c.activo }))}
          medios={medios.map((m) => ({ id: m.id, nombre: `${m.icono ?? ""} ${m.nombre}`.trim(), efectivo: m.es_efectivo, sinRecaudo: !m.afecta_recaudo, cuentaId: m.cuenta_tesoreria_id }))}
        />
      )}
    </main>
  );
}
