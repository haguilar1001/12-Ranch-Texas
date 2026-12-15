// Animales que no tienen dieta: se crean y, si nadie les pone ración, se olvidan.
// Cuenta como dieta una ración vigente de tipo dieta con cantidad > 0, del animal o de toda
// su categoría. No se alertan los grupos en 0 cabezas, los fallecidos/trasladados ni los que
// están en recintos externos (no comen de la bodega). Una dieta ya programada para los
// próximos días (vigente desde mañana o después) también cuenta: no es un olvido.

import { prisma } from "@/lib/db";
import { esRecintoExterno } from "@/lib/animales/dietas";
import { fechaBogota } from "@/lib/tiempo";

export interface AnimalParaDieta {
  id: string; nombre: string; categoria_id: string; categoria: string; cantidad: number; estado: string; recintoTipo: string | null;
  /** Marcado "no come de la bodega": nunca se alerta. */
  sinDietaBodega?: boolean;
}
export interface RacionParaDieta { animal_id: string | null; categoria_animal_id: string | null; cantidad: number }
export interface AnimalSinDieta { id: string; nombre: string; categoria_id: string; categoria: string }

export function calcularSinDieta(animales: AnimalParaDieta[], raciones: RacionParaDieta[]): AnimalSinDieta[] {
  const conAnimal = new Set<string>();
  const conCategoria = new Set<string>();
  for (const r of raciones) {
    if (!(r.cantidad > 0)) continue;
    if (r.animal_id) conAnimal.add(r.animal_id);
    else if (r.categoria_animal_id) conCategoria.add(r.categoria_animal_id);
  }
  return animales
    .filter((a) => a.cantidad > 0 && !a.sinDietaBodega && !["fallecido", "trasladado"].includes(a.estado) && !esRecintoExterno(a.recintoTipo))
    .filter((a) => !conAnimal.has(a.id) && !conCategoria.has(a.categoria_id))
    .map((a) => ({ id: a.id, nombre: a.nombre, categoria_id: a.categoria_id, categoria: a.categoria }))
    .sort((a, b) => a.categoria.localeCompare(b.categoria) || a.nombre.localeCompare(b.nombre));
}

export async function animalesSinDieta(): Promise<AnimalSinDieta[]> {
  const [animales, raciones] = await Promise.all([
    prisma.animal.findMany({
      where: { activo: true },
      select: { id: true, nombre: true, categoria_id: true, cantidad: true, estado: true, sin_dieta_bodega: true, categoria: { select: { nombre: true } }, recinto: { select: { tipo: true } } },
    }),
    // Vigentes hoy o programadas para después: basta con que no hayan terminado antes de hoy.
    prisma.racion.findMany({
      where: { activo: true, tipo: "dieta", OR: [{ vigente_hasta: null }, { vigente_hasta: { gte: new Date(`${fechaBogota()}T00:00:00-05:00`) } }] },
      select: { animal_id: true, categoria_animal_id: true, cantidad: true },
    }),
  ]);
  return calcularSinDieta(
    animales.map((a) => ({ id: a.id, nombre: a.nombre, categoria_id: a.categoria_id, categoria: a.categoria.nombre, cantidad: a.cantidad, estado: a.estado, recintoTipo: a.recinto?.tipo ?? null, sinDietaBodega: a.sin_dieta_bodega })),
    raciones,
  );
}
