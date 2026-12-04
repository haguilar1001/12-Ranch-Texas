// Jornales: días de trabajo de jornaleros (mantenimiento), con su valor y lo que hicieron.
// Se anotan día a día, se liquidan por semana (lunes a domingo) y se pagan por banco con el
// archivo de Bancolombia, o en efectivo. Cada jornalero está registrado con cédula; si se le paga por
// banco, también con banco y cuenta. PURO para probarlo.

import { BANCOS } from "@/lib/extras/extras";

export const UNIDADES_JORNAL = ["parque", "granja"] as const;
export type UnidadJornal = (typeof UNIDADES_JORNAL)[number];
export const ETIQUETA_UNIDAD: Record<UnidadJornal, string> = { parque: "Parque", granja: "Granja" };

/** Rubros donde va el gasto: siempre mantenimiento, en la unidad que corresponde. */
export const RUBRO_JORNALES: Record<UnidadJornal, [grupo: string, rubro: string]> = {
  parque: ["MANTENIMIENTO", "JORNALES"],
  granja: ["GRANJA", "MANTENIMIENTO"],
};

/** Tipo de transacción del archivo PAB: 37 ahorros, 27 corriente. */
export const TIPOS_CUENTA: Record<number, string> = { 37: "Ahorros", 27: "Corriente" };

const limpiar = (t: string | null | undefined) => (t ?? "").replace(/\s+/g, " ").trim();
const digitos = (t: string | null | undefined) => (t ?? "").replace(/\D/g, "");

// ------------------------------------------------------------------ Jornalero

export interface EntradaJornalero { nombre: string; documento: string; efectivo?: boolean; bancoCodigo: number | null; numeroCuenta: string; tipoTransaccion: number | null; telefono?: string | null }

export function validarJornalero(e: EntradaJornalero):
  | { ok: true; datos: { nombre: string; documento: string; pago_efectivo: boolean; banco_codigo: number | null; numero_cuenta: string | null; tipo_transaccion: number | null; telefono: string | null } }
  | { ok: false; error: string } {
  const nombre = limpiar(e.nombre);
  if (nombre.length < 3) return { ok: false, error: "Escribe el nombre completo del jornalero." };
  const documento = digitos(e.documento);
  if (documento.length < 5 || documento.length > 12) return { ok: false, error: "La cédula es obligatoria (solo números)." };
  const telefono = digitos(e.telefono) || null;
  const numero_cuenta = digitos(e.numeroCuenta);
  if (e.efectivo) {
    // En efectivo no hace falta banco; si ya trae uno completo se guarda, por si luego se le paga por banco.
    const conBanco = !!e.bancoCodigo && !!BANCOS[e.bancoCodigo] && numero_cuenta.length >= 6;
    return { ok: true, datos: { nombre, documento, pago_efectivo: true, banco_codigo: conBanco ? e.bancoCodigo : null, numero_cuenta: conBanco ? numero_cuenta : null, tipo_transaccion: conBanco ? (TIPOS_CUENTA[e.tipoTransaccion ?? 37] ? e.tipoTransaccion ?? 37 : 37) : null, telefono } };
  }
  if (!e.bancoCodigo || !BANCOS[e.bancoCodigo]) return { ok: false, error: "Escoge el banco (o marca que se le paga en efectivo)." };
  if (numero_cuenta.length < 6) return { ok: false, error: "Escribe el número de cuenta (o el celular, si es Nequi o Daviplata)." };
  const tipo = e.tipoTransaccion ?? 37;
  if (!TIPOS_CUENTA[tipo]) return { ok: false, error: "Escoge si la cuenta es de ahorros o corriente." };
  return { ok: true, datos: { nombre, documento, pago_efectivo: false, banco_codigo: e.bancoCodigo, numero_cuenta, tipo_transaccion: tipo, telefono } };
}

// ------------------------------------------------------------------ Jornal

export interface EntradaJornal { fecha: string; empleadoId: string; valor: number; descripcion: string; unidad: string }

export function validarJornal(e: EntradaJornal, hoy: string):
  | { ok: true; datos: { fecha: string; empleado_id: string; valor: number; descripcion: string; unidad: UnidadJornal } }
  | { ok: false; error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha ?? "")) return { ok: false, error: "Escoge el día." };
  if (e.fecha > hoy) return { ok: false, error: "No se pueden anotar jornales de días que no han pasado." };
  if (!e.empleadoId) return { ok: false, error: "Escoge el jornalero (o regístralo con su cédula y cuenta)." };
  if (!Number.isInteger(e.valor) || e.valor <= 0) return { ok: false, error: "Escribe el valor del día." };
  if (e.valor > 1_000_000) return { ok: false, error: "El valor del día parece muy alto. Revísalo." };
  const descripcion = limpiar(e.descripcion);
  if (descripcion.length < 3) return { ok: false, error: "Escribe brevemente qué hizo." };
  if (!UNIDADES_JORNAL.includes(e.unidad as UnidadJornal)) return { ok: false, error: "Escoge si fue para el Parque o la Granja." };
  return { ok: true, datos: { fecha: e.fecha, empleado_id: e.empleadoId, valor: e.valor, descripcion, unidad: e.unidad as UnidadJornal } };
}

// ------------------------------------------------------------------ Semana

export interface JornalLiq { empleadoId: string; nombre: string; documento: string | null; fecha: string; valor: number; unidad: string }
export interface FilaJornales { empleadoId: string; nombre: string; documento: string | null; porDia: number[]; dias: number; total: number }

/** Resumen de la semana: por persona (lo de cada día y el total), por día y por unidad. */
export function resumirSemana(jornales: JornalLiq[], dias: string[]) {
  const enSemana = jornales.filter((j) => dias.includes(j.fecha));
  const m = new Map<string, FilaJornales>();
  for (const j of enSemana) {
    const f = m.get(j.empleadoId) ?? { empleadoId: j.empleadoId, nombre: j.nombre, documento: j.documento, porDia: dias.map(() => 0), dias: 0, total: 0 };
    f.porDia[dias.indexOf(j.fecha)] += j.valor;
    f.total += j.valor;
    m.set(j.empleadoId, f);
  }
  const filas = [...m.values()].map((f) => ({ ...f, dias: f.porDia.filter((v) => v > 0).length })).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const porDia = dias.map((_, i) => filas.reduce((t, f) => t + f.porDia[i], 0));
  const porUnidad = UNIDADES_JORNAL.map((u) => ({ unidad: u, total: enSemana.filter((j) => j.unidad === u).reduce((t, j) => t + j.valor, 0) })).filter((x) => x.total > 0);
  return { filas, porDia, porUnidad, total: filas.reduce((t, f) => t + f.total, 0), jornales: enSemana.length };
}
