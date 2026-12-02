import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { jornaleros } from "@/lib/jornales/jornales-bd";
import JornalerosClient from "./JornalerosClient";

export const dynamic = "force-dynamic";

// Jornaleros: cédula y datos de banco de cada uno (para el archivo de pago Bancolombia).
export default async function JornalerosPage() {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  return <JornalerosClient lista={await jornaleros()} />;
}
