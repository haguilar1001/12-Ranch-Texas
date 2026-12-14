// Vigencia de las raciones. Una ración aplica en el día operativo F (Bogotá) si:
//   activo && (vigente_desde null o <= F) && (vigente_hasta null o >= F)
// Las raciones de siempre tienen vigencias null y siguen funcionando igual.
// Las vigencias se guardan como el inicio del día en Bogotá (00:00 -05:00) y se comparan
// por DÍA, nunca por instante.

import { fechaBogota, horaBogota } from "@/lib/tiempo";

export interface RacionConVigencia {
  activo: boolean;
  vigente_desde: Date | null;
  vigente_hasta: Date | null;
}

/** Instante con el que se guarda un día "YYYY-MM-DD": su inicio en Bogotá. */
export function diaComoFecha(ymd: string): Date {
  return new Date(`${ymd}T00:00:00-05:00`);
}

/** Día "YYYY-MM-DD" más/menos `dias` (aritmética de calendario, sin zonas horarias). */
export function sumarDias(ymd: string, dias: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Mañana en Bogotá ("YYYY-MM-DD"). */
export function mananaBogota(ahora: Date = new Date()): string {
  return sumarDias(fechaBogota(ahora), 1);
}

/** ¿La ración aplica en el día `fecha` ("YYYY-MM-DD")? */
export function racionVigenteEn(r: RacionConVigencia, fecha: string): boolean {
  if (!r.activo) return false;
  if (r.vigente_desde && fechaBogota(r.vigente_desde) > fecha) return false;
  if (r.vigente_hasta && fechaBogota(r.vigente_hasta) < fecha) return false;
  return true;
}

/**
 * El mismo criterio como filtro de Prisma (`where`), para no traer raciones que no aplican.
 * Se mezcla con el resto del where: `{ ...filtroVigencia(f), tipo: "dieta" }`.
 */
export function filtroVigencia(fecha: string) {
  const inicio = new Date(`${fecha}T00:00:00-05:00`);
  const fin = new Date(`${fecha}T23:59:59.999-05:00`);
  return {
    activo: true,
    AND: [
      { OR: [{ vigente_desde: null }, { vigente_desde: { lte: fin } }] },
      { OR: [{ vigente_hasta: null }, { vigente_hasta: { gte: inicio } }] },
    ],
  };
}

/**
 * Un suplemento creado hoy no sale en los turnos de hoy cuya hora ya pasó al crearlo
 * (nadie va a dar a las 7 a. m. lo que se ordenó a las 9). Los demás días sí sale en todos.
 */
export function suplementoAplicaEnTurno(creadoEn: Date, fecha: string, franja: string): boolean {
  if (fechaBogota(creadoEn) !== fecha) return true;
  return horaBogota(creadoEn) < franja;
}
