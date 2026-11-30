import { prisma } from "@/lib/db";
import { rutaRubro } from "./validar";

/**
 * Rubros activos para escoger en una lista ("MANTENIMIENTO › EQUIPOS"), ordenados por su ruta.
 * Los grupos que tienen rubros dentro no se ofrecen: se escoge el rubro de abajo.
 */
export async function rubrosParaEscoger(): Promise<{ id: string; ruta: string }[]> {
  const rubros = await prisma.rubroGasto.findMany({ where: { activo: true }, select: { id: true, nombre: true, padre_id: true } });
  const mapa = new Map(rubros.map((r) => [r.id, { nombre: r.nombre, padre_id: r.padre_id }]));
  const conHijos = new Set(rubros.map((r) => r.padre_id).filter(Boolean));
  return rubros
    .filter((r) => !conHijos.has(r.id))
    .map((r) => ({ id: r.id, ruta: rutaRubro(r.id, mapa) }))
    .sort((a, b) => a.ruta.localeCompare(b.ruta, "es"));
}
