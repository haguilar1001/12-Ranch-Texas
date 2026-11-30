import Link from "next/link";
import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { cuentasConSaldo, recaudosPorRecibir, ventasElectronicasPorRecibir } from "@/lib/tesoreria/tesoreria-bd";
import RecibirClient from "./RecibirClient";

export const dynamic = "force-dynamic";

// Lo que la taquilla entrega a tesorería: el efectivo de los recaudos y las ventas electrónicas por día.
export default async function RecibirPage() {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const [cuentas, recaudos, ventas] = await Promise.all([cuentasConSaldo(true), recaudosPorRecibir(), ventasElectronicasPorRecibir()]);
  const cajas = cuentas.filter((c) => c.tipo === "caja_general");

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Recibir de la taquilla</h1>
        <Link href="/admin/tesoreria" className="text-sm text-ranch-marron underline">← Saldos y cuentas</Link>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">
        Confirma lo que llegó: el efectivo de cada recaudo entra a la caja general y las ventas con tarjeta, transferencia o billetera entran a su cuenta.
        Solo aparece lo que pasó desde la fecha del saldo inicial de cada cuenta.
      </p>
      {!cajas.length && !ventas.length && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          No hay nada que recibir todavía: crea la caja general y asigna los medios de pago a sus cuentas en <Link href="/admin/tesoreria" className="font-semibold underline">Saldos y cuentas</Link>.
        </p>
      )}
      <RecibirClient hoy={fechaBogota()} cajas={cajas.map((c) => ({ id: c.id, nombre: c.nombre }))} recaudos={recaudos} ventas={ventas} />
    </main>
  );
}
