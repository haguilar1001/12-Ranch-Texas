// Alimentación FUERA DE LA DIETA (enfermedad, desnutrición, recuperación...). Dos formas:
//   · "Solo esta vez": una entrega suelta (bitácora con ración null + salida de kardex).
//   · "Varios días": un SUPLEMENTO (Racion tipo suplemento) con fecha de fin: aparece en la
//     planilla cada turno hasta esa fecha y luego deja de aparecer solo.

import { sumarDias } from "./vigencia";

export const MOTIVOS_EXTRA = [
  { value: "enfermedad", label: "Enfermedad" },
  { value: "desnutricion", label: "Desnutrición" },
  { value: "recuperacion", label: "Recuperación" },
  { value: "tratamiento", label: "Tratamiento" },
  { value: "otro", label: "Otro" },
] as const;

export type MotivoExtraValor = (typeof MOTIVOS_EXTRA)[number]["value"];

export const etiquetaMotivoExtra = (m: string | null | undefined): string =>
  MOTIVOS_EXTRA.find((x) => x.value === m)?.label ?? "—";

export const esMotivoExtra = (m: string | null | undefined): m is MotivoExtraValor =>
  MOTIVOS_EXTRA.some((x) => x.value === m);

/** Tope razonable para un suplemento: pasado esto es una dieta, no un extra. */
export const MAX_DIAS_SUPLEMENTO = 180;

/** Valida la fecha fin de un suplemento de varios días. Devuelve el error o null si está bien. */
export function errorFechaFinSuplemento(hasta: string | null | undefined, hoy: string): string | null {
  if (!hasta || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) return "Indica hasta qué fecha se da el suplemento.";
  if (hasta < hoy) return "La fecha fin no puede ser anterior a hoy.";
  if (hasta > sumarDias(hoy, MAX_DIAS_SUPLEMENTO)) return `Un suplemento dura como máximo ${MAX_DIAS_SUPLEMENTO} días; si es permanente, cambia la dieta.`;
  return null;
}
