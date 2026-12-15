// Planilla de alimentación por turno. Reemplaza el reparto automático (que daba por
// entregado lo de la dieta aunque no hubiera alimento en bodega): la app propone lo
// TEÓRICO de cada ración en el turno y el operario confirma o corrige lo REAL.
//
//   · Equinos: 3 turnos (7 a.m., 12 m., 4 p.m.); el resto: 2 (7 a.m. y 4 p.m.).
//   · Cada turno lleva la cantidad del día repartida entre los turnos.
//   · Consumo libre (sal, melaza...): se registra UNA vez al día, en el primer turno.
//
// Todo en unidad base (g/ml/und) para guardar; la planilla muestra kg, pacas o litros.

import { cantidadPorEntrega, type FrecuenciaRacion, type ModoRacion } from "./racion";
import { textoConsumo, unidadConsumo, type AlimentoUnidad } from "./unidades";
import { parseNumero } from "./dietas";
import { formatearNumero } from "@/lib/dinero/numero";
import { franjasEfectivas, esConsumoLibre, cantidadPorFranja, type Franja } from "./auto-alimentacion";

export const ETIQUETA_FRANJA: Record<Franja, string> = {
  "07:00": "7:00 a. m.",
  "12:00": "12:00 m.",
  "16:00": "4:00 p. m.",
};

export interface RacionPlanilla {
  id: string;
  destino: string;
  categoria: string;
  cabezas: number;
  cantidad: number;
  unidad: string;
  modo: ModoRacion;
  frecuencia: FrecuenciaRacion;
  horario: string | null;
  /** Turnos propios de la ración; vacío o ausente = los de la categoría. */
  franjas?: string[];
  alimento: AlimentoUnidad & { id: string; nombre: string };
}

/** Turnos en los que aparece la ración. */
export function franjasDeRacion(r: Pick<RacionPlanilla, "categoria" | "horario" | "franjas">): readonly Franja[] {
  const franjas = franjasEfectivas(r.categoria, r.franjas);
  return esConsumoLibre(r.horario) ? [franjas[0]] : franjas;
}

/** Lo teórico de la ración en ESE turno, en unidad base. null si no le toca o no se puede convertir. */
export function teoricoEnFranja(r: RacionPlanilla, franja: Franja): number | null {
  const franjas = franjasDeRacion(r);
  if (!franjas.includes(franja)) return null;
  const diaria = cantidadPorEntrega({ cantidad: r.cantidad, unidad: r.unidad, modo: r.modo, frecuencia: r.frecuencia }, r.cabezas, r.alimento);
  if (diaria === null) return null;
  return cantidadPorFranja(diaria, franjas.length);
}

/**
 * En qué unidad se escribe lo real en la planilla: la de CONSUMO (gramos enteros; pacas con
 * 2 decimales para lo que se consume por paca, como el heno). Ver `unidadConsumo`.
 */
export function unidadPlanilla(alimento: AlimentoUnidad): { unidad: string; base: number; decimales: number } {
  return unidadConsumo(alimento);
}

/** Unidad base → número para el campo de la planilla ("3.000", "0,33"). */
export function aValorPlanilla(base: number, alimento: AlimentoUnidad): string {
  const { base: factor, decimales } = unidadConsumo(alimento);
  return formatearNumero(base / factor, { max: decimales });
}

/** Texto legible en unidad de consumo: "3.000 g", "1 paca", "0,33 paca". */
export function textoPlanilla(base: number, alimento: AlimentoUnidad): string {
  return textoConsumo(base, alimento);
}

/**
 * Estado del registro según lo real frente a lo teórico. `margen` (unidad base) es la
 * precisión de la planilla: lo que falta por puro redondeo no vuelve "parcial" una entrega.
 */
export function estadoEntrega(real: number, teorico: number, margen = 0): "realizada" | "parcial" | "omitida" {
  if (real <= 0) return "omitida";
  return real < teorico - margen ? "parcial" : "realizada";
}

/**
 * Precisión de la planilla en unidad base: se escribe con los decimales de su unidad (media
 * unidad del último decimal). En gramos enteros el margen es 0; en pacas, 0,005 paca.
 */
export function margenPlanilla(alimento: AlimentoUnidad): number {
  const { base, decimales } = unidadPlanilla(alimento);
  return Math.floor(base * 0.5 * 10 ** -decimales);
}

/**
 * Lo REAL de una celda a unidad base. Si lo escrito es lo mismo que se sugirió, se guarda el
 * teórico EXACTO (la planilla muestra 2 decimales y 0,33 paca no es 1/3 de paca).
 */
export function resolverReal(texto: string, teorico: number, alimento: AlimentoUnidad): { real: number; estado: "realizada" | "parcial" | "omitida" } | null {
  const escrito = parseNumero(texto);
  if (escrito === null || escrito < 0) return null;
  const sugerido = parseNumero(aValorPlanilla(teorico, alimento));
  const real = sugerido !== null && escrito === sugerido ? teorico : Math.round(escrito * unidadPlanilla(alimento).base);
  return { real, estado: estadoDeEntrega(real, teorico, alimento) };
}

/** Estado de una entrega ya resuelta, con el margen de precisión de la planilla. */
export function estadoDeEntrega(real: number, teorico: number, alimento: AlimentoUnidad) {
  return estadoEntrega(real, teorico, margenPlanilla(alimento));
}

/**
 * Con qué se cruza lo ya registrado en un turno: destino + alimento + turno + tipo. NO por
 * ración: si la dieta cambia "desde hoy" después de guardar el turno, la ración nueva
 * (otro id) sigue saliendo como ya registrada y no se descuenta doble.
 */
export function claveRegistro(x: {
  animal_id: string | null; categoria_animal_id: string | null; alimento_id: string; franja: string; suplemento: boolean;
}): string {
  return [x.animal_id ?? `cat:${x.categoria_animal_id}`, x.alimento_id, x.franja, x.suplemento ? "suplemento" : "dieta"].join("|");
}

/** Instante del registro: hoy = ahora; un día pasado = la hora del turno ese día. */
export function fechaDelTurno(fecha: string, franja: Franja, hoy: string, ahora: Date): Date {
  return fecha === hoy ? ahora : new Date(`${fecha}T${franja}:00-05:00`);
}
