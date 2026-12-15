// Alimentos que se consumen en su unidad de compra (el heno, por paca) NO van por casilla de
// cada animal en la planilla: van en UN bloque por categoría + alimento, con lo teórico total y
// una sola casilla para lo real total. Al guardar, lo real se reparte entre las raciones del
// bloque EN PROPORCIÓN a su teórico, para que cada animal conserve su registro y el kardex
// sume exactamente lo que se dio. Puro: sin base de datos.

import type { AlimentoUnidad } from "./unidades";

/** ¿Esta ración va en el bloque? Solo la dieta de los alimentos que se consumen en unidad de compra. */
export function vaEnBloque(r: { suplemento: boolean; alimento: AlimentoUnidad }): boolean {
  return !r.suplemento && !!r.alimento.consumo_en_unidad_compra && !!r.alimento.equivalencia_g;
}

/** Clave del bloque: categoría + alimento. */
export const claveBloque = (categoria: string, alimentoId: string) => `${categoria}|${alimentoId}`;

/**
 * Reparte `total` (entero, unidad base) entre `pesos` en proporción a cada peso. Todo en enteros:
 * cada parte se redondea hacia abajo y el residuo va a la ÚLTIMA, así la suma es exactamente `total`.
 */
export function repartirProporcional(total: number, pesos: readonly number[]): number[] {
  const n = pesos.length;
  if (n === 0) return [];
  const suma = pesos.reduce((t, p) => t + p, 0);
  if (total <= 0) return pesos.map(() => 0);
  if (suma <= 0) {
    // Sin pesos: partes iguales.
    const base = Math.floor(total / n);
    return pesos.map((_, i) => (i === n - 1 ? total - base * (n - 1) : base));
  }
  const partes = pesos.map((p) => Math.floor((total * p) / suma));
  partes[n - 1] += total - partes.reduce((t, p) => t + p, 0);
  return partes;
}

/** Estado agregado de un bloque ya registrado a partir de los estados de sus raciones. */
export function estadoDeBloque(estados: readonly string[]): "realizada" | "parcial" | "omitida" {
  if (estados.length > 0 && estados.every((e) => e === "omitida")) return "omitida";
  return estados.some((e) => e === "parcial" || e === "omitida") ? "parcial" : "realizada";
}
