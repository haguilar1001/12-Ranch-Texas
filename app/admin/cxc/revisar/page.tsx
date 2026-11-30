import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { ventasPorRevisar } from "@/lib/cxc/cxc-bd";
import RevisarClient from "./RevisarClient";

export const dynamic = "force-dynamic";

// Ventas de taquilla registradas como DAVIPLATA que pueden ser, en realidad, ventas a crédito.
export default async function RevisarPage({ searchParams }: { searchParams: Promise<{ medio?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const medio = (await searchParams).medio === "TRANSFERENCIA" ? "TRANSFERENCIA" : "DAVIPLATA";
  const ventas = await ventasPorRevisar(medio, "2026-01-01");
  return <RevisarClient medio={medio} ventas={ventas.filter((v) => v.monto >= (medio === "DAVIPLATA" ? 0 : 1_000_000))} />;
}
