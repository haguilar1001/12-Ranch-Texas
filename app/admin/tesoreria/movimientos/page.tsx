import Link from "next/link";
import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { cuentasConSaldo, extractoCuenta } from "@/lib/tesoreria/tesoreria-bd";
import MovimientosClient from "./MovimientosClient";

export const dynamic = "force-dynamic";

export default async function MovimientosTesoreriaPage({ searchParams }: { searchParams: Promise<{ cuenta?: string; mes?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const mes = /^\d{4}-\d{2}$/.test(sp.mes ?? "") ? sp.mes! : hoy.slice(0, 7);
  const cuentas = (await cuentasConSaldo()).filter((c) => c.activo);
  if (!cuentas.length) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="text-2xl font-black text-ranch-marron">Movimientos de tesorería</h1>
        <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">Primero crea las cuentas en <Link href="/admin/tesoreria" className="font-semibold underline">Tesorería → Saldos y cuentas</Link>.</p>
      </main>
    );
  }
  const cuenta = cuentas.find((c) => c.id === sp.cuenta) ?? cuentas[0];
  const ext = (await extractoCuenta(cuenta.id, mes))!;

  return (
    <MovimientosClient
      hoy={hoy}
      mes={mes}
      cuentas={cuentas.map((c) => ({ id: c.id, nombre: c.nombre, tipo: c.tipo, saldo: c.saldo, fechaInicial: c.fechaInicial, saldoInicial: c.saldoInicial }))}
      cuentaId={cuenta.id}
      extracto={ext}
    />
  );
}
