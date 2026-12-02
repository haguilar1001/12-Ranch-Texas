// Jornales: días de trabajo de jornaleros (mantenimiento), con su valor y lo que hicieron.
// Se anotan día a día y se liquidan por semana (lunes a domingo). PURO para poder probarlo.

export const UNIDADES_JORNAL = ["parque", "granja"] as const;
export type UnidadJornal = (typeof UNIDADES_JORNAL)[number];
export const ETIQUETA_UNIDAD: Record<UnidadJornal, string> = { parque: "Parque", granja: "Granja" };

/** Rubros donde va el gasto: siempre mantenimiento, en la unidad que corresponde. */
export const RUBRO_JORNALES: Record<UnidadJornal, [grupo: string, rubro: string]> = {
  parque: ["MANTENIMIENTO", "JORNALES"],
  granja: ["GRANJA", "MANTENIMIENTO"],
};

export interface EntradaJornal { fecha: string; nombre: string; documento?: string | null; valor: number; descripcion: string; unidad: string }

export function validarJornal(e: EntradaJornal, hoy: string): { ok: true; datos: Required<Omit<EntradaJornal, "documento">> & { documento: string | null; unidad: UnidadJornal } } | { ok: false; error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha ?? "")) return { ok: false, error: "Escoge el día." };
  if (e.fecha > hoy) return { ok: false, error: "No se pueden anotar jornales de días que no han pasado." };
  const nombre = (e.nombre ?? "").replace(/\s+/g, " ").trim();
  if (nombre.length < 3) return { ok: false, error: "Escribe el nombre del jornalero." };
  if (!Number.isInteger(e.valor) || e.valor <= 0) return { ok: false, error: "Escribe el valor del día." };
  if (e.valor > 1_000_000) return { ok: false, error: "El valor del día parece muy alto. Revísalo." };
  const descripcion = (e.descripcion ?? "").replace(/\s+/g, " ").trim();
  if (descripcion.length < 3) return { ok: false, error: "Escribe brevemente qué hizo." };
  if (!UNIDADES_JORNAL.includes(e.unidad as UnidadJornal)) return { ok: false, error: "Escoge si fue para el Parque o la Granja." };
  const documento = (e.documento ?? "").replace(/[^\dA-Za-z]/g, "") || null;
  return { ok: true, datos: { fecha: e.fecha, nombre, documento, valor: e.valor, descripcion, unidad: e.unidad as UnidadJornal } };
}

export interface JornalLiq { nombre: string; documento: string | null; fecha: string; valor: number; unidad: string }
export interface FilaJornales { nombre: string; documento: string | null; porDia: number[]; dias: number; total: number }

/** Resumen de la semana: por persona (lo de cada día y el total), por día y por unidad. */
export function resumirSemana(jornales: JornalLiq[], dias: string[]) {
  const clave = (j: JornalLiq) => j.nombre.trim().toUpperCase();
  const m = new Map<string, FilaJornales>();
  for (const j of jornales) {
    const i = dias.indexOf(j.fecha);
    if (i < 0) continue;
    const f = m.get(clave(j)) ?? { nombre: j.nombre, documento: j.documento, porDia: dias.map(() => 0), dias: 0, total: 0 };
    f.porDia[i] += j.valor;
    f.total += j.valor;
    f.documento ??= j.documento;
    m.set(clave(j), f);
  }
  const filas = [...m.values()].map((f) => ({ ...f, dias: f.porDia.filter((v) => v > 0).length })).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const porDia = dias.map((_, i) => filas.reduce((t, f) => t + f.porDia[i], 0));
  const porUnidad = UNIDADES_JORNAL.map((u) => ({ unidad: u, total: jornales.filter((j) => j.unidad === u && dias.includes(j.fecha)).reduce((t, j) => t + j.valor, 0) })).filter((x) => x.total > 0);
  return { filas, porDia, porUnidad, total: filas.reduce((t, f) => t + f.total, 0), jornales: jornales.filter((j) => dias.includes(j.fecha)).length };
}
