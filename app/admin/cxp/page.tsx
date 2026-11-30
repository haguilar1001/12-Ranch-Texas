import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { facturasPorPagar } from "@/lib/cxp/cxp-bd";
import { resumenVencimientos } from "@/lib/cxp/cxp";
import { cuentasConSaldo } from "@/lib/tesoreria/tesoreria-bd";
import CxpClient from "./CxpClient";

export const dynamic = "force-dynamic";

// Cuentas por pagar: facturas con saldo, por vencimiento, con pagos y abonos desde tesorería.
export default async function CxpPage({ searchParams }: { searchParams: Promise<{ tramo?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const [facturas, cuentas] = await Promise.all([facturasPorPagar(hoy), cuentasConSaldo(true)]);
  return (
    <CxpClient
      vista="todas"
      hoy={hoy}
      tramoInicial={(await searchParams).tramo ?? null}
      facturas={facturas}
      resumen={resumenVencimientos(facturas, hoy)}
      cuentas={cuentas.map((c) => ({ id: c.id, nombre: c.nombre, saldo: c.saldo, fechaInicial: c.fechaInicial }))}
    />
  );
}
