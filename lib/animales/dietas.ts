// Cuadro de dietas: una fila por animal o grupo, una columna por alimento y, en cada celda,
// la cantidad DIARIA POR CABEZA. Aquí vive la lógica pura (sin base de datos):
//
//   · pasar una ración (con su modo, frecuencia y unidad) a "por cabeza por día" en la
//     unidad de la columna, y de vuelta a un entero para guardarla;
//   · decidir, por cada celda cambiada, qué ración vieja se cierra y cuál nueva se crea.
//
// Una dieta NUNCA se sobrescribe ni se borra: se cierra con `vigente_hasta` y se crea otra
// con `vigente_desde`. Así los kardex, la bitácora y los reportes viejos siguen cuadrando.

import { aBase, factorBase, normalizarUnidad, type AlimentoUnidad } from "./unidades";
import { consumoBaseDiario, type RacionCalculo } from "./racion";
import { esConsumoLibre } from "./auto-alimentacion";
import { sumarDias } from "./vigencia";

export const MARCA_CONSUMO_LIBRE = "CONSUMO LIBRE";

/** Los recintos de tipo "externo" (p. ej. YOPAL) no se alimentan desde la bodega. */
export function esRecintoExterno(tipo: string | null | undefined): boolean {
  return (tipo ?? "").trim().toLowerCase() === "externo";
}

/**
 * "0,5", "0.5", "1.500", "1.500,5" → número. null si está vacío o no es válido.
 * Con coma: la coma es el decimal y los puntos son miles. Sin coma: un punto seguido de
 * EXACTAMENTE 3 dígitos es de miles ("1.500" = 1500, "1.500.000" = 1500000); cualquier otro
 * punto es decimal ("0.5", "1.5", "2.25").
 */
export function parseNumero(texto: string | number | null | undefined): number | null {
  if (typeof texto === "number") return Number.isFinite(texto) ? texto : null;
  const limpio = (texto ?? "").trim().replace(/\s/g, "");
  if (!limpio) return null;
  let normalizado = limpio;
  if (limpio.includes(",")) normalizado = limpio.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(limpio)) normalizado = limpio.replace(/\./g, "");
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : null;
}

/** Número → texto para el campo ("0,5", "12"). */
export function textoCelda(n: number | null): string {
  return n === null ? "" : n.toLocaleString("es-CO", { maximumFractionDigits: 3, useGrouping: false });
}

/** Unidades en las que se puede capturar una columna de este alimento (solo las convertibles). */
export function unidadesDeColumna(alimento: AlimentoUnidad): string[] {
  const candidatas = [normalizarUnidad(alimento.unidad_medida), "kg", "g", "litro", "ml", "unidad"];
  return [...new Set(candidatas)].filter((u) => factorBase(u, alimento) !== null);
}

/** Unidad por defecto de una columna nueva: la de compra si es paca, litro o unidad; si no, kg. */
export function unidadInicialColumna(alimento: AlimentoUnidad): string {
  const u = normalizarUnidad(alimento.unidad_medida);
  if (u === "paca" && alimento.equivalencia_g) return "paca";
  if (["l", "lt", "litro", "litros"].includes(u)) return "litro";
  if (["ml"].includes(u)) return "ml";
  if (["unidad", "unidades", "und", "u"].includes(u)) return "unidad";
  return "kg";
}

/** La unidad que más usan las raciones existentes de un alimento (para la columna). */
export function unidadMasUsada(unidades: string[], alimento: AlimentoUnidad): string {
  const cuenta = new Map<string, number>();
  for (const u of unidades) cuenta.set(u, (cuenta.get(u) ?? 0) + 1);
  const mejor = [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return mejor && factorBase(mejor, alimento) !== null ? mejor : unidadInicialColumna(alimento);
}

/**
 * Cantidad DIARIA POR CABEZA de una ración, expresada en `unidadColumna`. Respeta el modo
 * (individual / lote) y la frecuencia (semanal, mensual…). null si no se puede convertir.
 */
export function valorPorCabezaDia(
  racion: RacionCalculo,
  cabezas: number,
  alimento: AlimentoUnidad,
  unidadColumna: string,
): number | null {
  if (cabezas <= 0) return null;
  const total = consumoBaseDiario(racion, cabezas, alimento);
  const f = factorBase(unidadColumna, alimento);
  if (total === null || f === null || f === 0) return null;
  return Math.round((total / cabezas / f) * 1000) / 1000;
}

/** El valor de la celda a un entero y su unidad, como se guarda en `Racion`: 0,5 paca → 10000 g. */
export function cantidadParaGuardar(
  valor: number,
  unidadColumna: string,
  alimento: AlimentoUnidad,
): { cantidad: number; unidad: string } | null {
  if (!(valor > 0)) return null;
  if (Number.isInteger(valor)) return { cantidad: valor, unidad: unidadColumna };
  const base = aBase(valor, unidadColumna, alimento);
  if (base === null || base <= 0) return null;
  const liquido = ["l", "lt", "litro", "litros", "ml"].includes(normalizarUnidad(alimento.unidad_medida));
  return { cantidad: base, unidad: liquido ? "ml" : "g" };
}

export const OBS_REEMPLAZADA = "Reemplazada antes de entrar en vigencia";

/**
 * Cómo se cierra una ración al cambiar una celda desde `desde`. NUNCA se apaga (`activo`
 * sigue en true): la que la cierra es `vigente_hasta`, para que la planilla de días
 * anteriores siga mostrándola.
 *  · La que ya regía: queda vigente hasta el día anterior.
 *  · La que estaba programada para entrar en `desde` o después: nunca llega a aplicar
 *    (`vigente_hasta` = su `vigente_desde` − 1 día) y queda anotado.
 */
export function cierreDeRacion(
  vigenteDesde: string | null,
  desde: string,
): { vigente_hasta: string; reemplazada: boolean } {
  if (vigenteDesde !== null && vigenteDesde >= desde) return { vigente_hasta: sumarDias(vigenteDesde, -1), reemplazada: true };
  return { vigente_hasta: sumarDias(desde, -1), reemplazada: false };
}

export interface RacionExistente {
  id: string;
  /** Día "YYYY-MM-DD" (Bogotá) desde el que rige, o null. */
  vigente_desde: string | null;
  horario: string | null;
  observaciones: string | null;
}

export interface EntradaCelda {
  /** Raciones tipo dieta que cubren esta celda en la fecha `desde`. */
  existentes: RacionExistente[];
  /** Raciones de la misma celda programadas para entrar DESPUÉS de `desde`: también se cierran. */
  futuras?: RacionExistente[];
  /** Lo que muestra la celda ahora (suma de las existentes), por cabeza y por día. */
  valorActual: number | null;
  /** Lo que escribió el usuario; vacío = quitar este alimento. */
  valorNuevo: string;
  unidadColumna: string;
  consumoLibre: boolean;
  alimento: AlimentoUnidad;
  desde: string;
}

export interface CambioCelda {
  cerrar: Array<{ id: string; vigente_hasta: string; observaciones?: string }>;
  crear: { cantidad: number; unidad: string; horario: string | null; observaciones: string | null } | null;
}

/**
 * Qué hacer con UNA celda cambiada. Devuelve `null` si en realidad no cambia nada, o
 * `{ error }` si el valor no sirve. Vaciar la celda (o escribir 0) cierra la ración.
 */
export function planearCambioCelda(e: EntradaCelda): CambioCelda | { error: string } | null {
  const texto = e.valorNuevo.trim();
  const n = texto === "" ? null : parseNumero(texto);
  if (texto !== "" && (n === null || n < 0)) return { error: `"${e.valorNuevo}" no es una cantidad válida.` };
  const nuevo = n !== null && n > 0 ? n : null;

  const actual = e.valorActual !== null && e.valorActual > 0 ? e.valorActual : null;
  if (nuevo === null && e.existentes.length === 0) return null;
  if (nuevo !== null && actual !== null && Math.abs(nuevo - actual) < 0.0005 && e.existentes.length === 1) return null;

  let crear: CambioCelda["crear"] = null;
  if (nuevo !== null) {
    const guardar = cantidadParaGuardar(nuevo, e.unidadColumna, e.alimento);
    if (!guardar) return { error: `La cantidad no se puede convertir a "${e.unidadColumna}" para este alimento, o es demasiado pequeña (menos de 1 g).` };
    // La ración nueva hereda el horario y las observaciones de la primera vieja.
    const base = e.existentes[0];
    crear = {
      ...guardar,
      horario: e.consumoLibre ? MARCA_CONSUMO_LIBRE : base?.horario && !esConsumoLibre(base.horario) ? base.horario : null,
      observaciones: base?.observaciones ?? null,
    };
  }

  const cerrar = [...e.existentes, ...(e.futuras ?? [])].map((r) => {
    const c = cierreDeRacion(r.vigente_desde, e.desde);
    return {
      id: r.id,
      vigente_hasta: c.vigente_hasta,
      ...(c.reemplazada ? { observaciones: r.observaciones ? `${r.observaciones} · ${OBS_REEMPLAZADA}` : OBS_REEMPLAZADA } : {}),
    };
  });
  return { cerrar, crear };
}

/** Consumo diario TOTAL (unidad base) de una columna: Σ valor por cabeza × cabezas de cada fila. */
export function totalColumnaBase(
  filas: Array<{ cabezas: number; valor: string }>,
  unidadColumna: string,
  alimento: AlimentoUnidad,
): number {
  let total = 0;
  for (const f of filas) {
    const v = parseNumero(f.valor);
    if (v === null || v <= 0) continue;
    const b = consumoBaseDiario({ cantidad: v, unidad: unidadColumna, modo: "individual", frecuencia: "diaria" }, f.cabezas, alimento);
    if (b !== null) total += b;
  }
  return total;
}
