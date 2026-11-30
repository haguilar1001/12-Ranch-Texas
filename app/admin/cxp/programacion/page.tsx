import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { facturasPorPagar } from "@/lib/cxp/cxp-bd";
import { resumenVencimientos } from "@/lib/cxp/cxp";
import { cuentasConSaldo } from "@/lib/tesoreria/tesoreria-bd";
import CxpClient from "../CxpClient";

export const dynamic = "force-dynamic";

// Programación de pagos: qué se paga cada día, desde qué cuenta, y si la cuenta alcanza.
export default async function ProgramacionPage() {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const [facturas, cuentas] = await Promise.all([facturasPorPagar(hoy), cuentasConSaldo(true)]);
  return (
    <CxpClient
      vista="programacion"
      hoy={hoy}
      tramoInicial={null}
      facturas={facturas}
      resumen={resumenVencimientos(facturas, hoy)}
      cuentas={cuentas.map((c) => ({ id: c.id, nombre: c.nombre, saldo: c.saldo, fechaInicial: c.fechaInicial }))}
    />
  );
}
