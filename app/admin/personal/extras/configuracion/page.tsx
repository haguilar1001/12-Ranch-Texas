import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { tarifaVigente } from "@/lib/extras/extras";
import { parametrosExtras, tarifasPorCargo } from "@/lib/extras/extras-bd";
import ConfigClient from "./ConfigClient";

export const dynamic = "force-dynamic";

// Extras: cargos con sus tarifas (con vigencia), datos del pago a Bancolombia y de los planos contables.
export default async function ConfigExtrasPage() {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const [cargos, tarifas, params, areas] = await Promise.all([
    prisma.cargoExtra.findMany({ orderBy: [{ activo: "desc" }, { orden: "asc" }, { nombre: "asc" }] }),
    tarifasPorCargo(),
    parametrosExtras(),
    prisma.areaTrabajo.findMany({ where: { activo: true }, select: { id: true, nombre: true, centro_costo: true }, orderBy: { nombre: "asc" } }),
  ]);
  return (
    <ConfigClient
      admin={tieneRol(s.rol, "administrador")}
      hoy={hoy}
      params={params}
      areas={areas.map((a) => ({ id: a.id, nombre: a.nombre, centro: a.centro_costo }))}
      cargos={cargos.map((c) => {
        const ts = tarifas.get(c.id) ?? [];
        const v = tarifaVigente(ts, hoy);
        const proxima = ts.filter((t) => t.vigenteDesde > hoy).sort((a, b) => a.vigenteDesde.localeCompare(b.vigenteDesde))[0] ?? null;
        return { id: c.id, nombre: c.nombre, activo: c.activo, vigente: v, proxima, historial: ts.length };
      })}
    />
  );
}
