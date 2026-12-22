import { redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { catalogoPaquetes } from "@/lib/bonos/bonos-bd";
import PaquetesClient from "./PaquetesClient";

export const dynamic = "force-dynamic";

export default async function PaquetesPage() {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const paquetes = await catalogoPaquetes(hoy, false, tieneRol(s.rol, "administrador"));
  return <PaquetesClient hoy={hoy} puedeEditar={tieneRol(s.rol, "administrador")} paquetes={paquetes} />;
}
