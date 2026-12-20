// Raciones que salen en la planilla de un día (con lo que necesita la planilla y el informe de
// despacho). Lee la base de datos: no lleva permisos, los pone quien la llama.
import { prisma } from "@/lib/db";
import { filtroVigencia } from "./vigencia";
import type { RacionPlanilla } from "./planilla";

export type RacionDePlanilla = RacionPlanilla & {
  existencia: number | null; animal_id: string | null; categoria_animal_id: string | null; recinto_id: string | null;
  suplemento: boolean; motivo_extra: "enfermedad" | "desnutricion" | "recuperacion" | "tratamiento" | "otro" | null;
  ordenado_por: string | null; vigente_hasta: Date | null; creado_en: Date;
};

/** Raciones que aplican en el día `fecha` (activas y dentro de su vigencia). */
export async function racionesParaPlanilla(fecha: string): Promise<RacionDePlanilla[]> {
  const raciones = await prisma.racion.findMany({
    where: filtroVigencia(fecha),
    include: { alimento: true, categoria: true, animal: { include: { categoria: true } } },
  });
  const grupos = await prisma.animal.findMany({ where: { activo: true }, select: { categoria_id: true, cantidad: true } });
  const porCategoria = new Map<string, number>();
  for (const g of grupos) porCategoria.set(g.categoria_id, (porCategoria.get(g.categoria_id) ?? 0) + g.cantidad);
  return raciones
    .filter((r) => r.animal || r.categoria)
    .map((r) => ({
      id: r.id,
      destino: r.animal ? r.animal.nombre : `${r.categoria!.nombre} (categoría)`,
      categoria: r.animal ? r.animal.categoria.nombre : r.categoria!.nombre,
      cabezas: r.animal ? r.animal.cantidad : porCategoria.get(r.categoria_animal_id!) ?? 0,
      cantidad: r.cantidad,
      unidad: r.unidad,
      modo: r.modo,
      frecuencia: r.frecuencia,
      horario: r.horario,
      franjas: r.franjas,
      alimento: r.alimento,
      existencia: r.alimento.existencia_base,
      animal_id: r.animal_id,
      categoria_animal_id: r.categoria_animal_id,
      recinto_id: r.animal?.recinto_id ?? null,
      suplemento: r.tipo === "suplemento",
      motivo_extra: r.motivo_extra,
      ordenado_por: r.ordenado_por,
      vigente_hasta: r.vigente_hasta,
      creado_en: r.creado_en,
    }));
}

/** Lo que toca dar en cada turno del día, con lo que ya se registró. */
