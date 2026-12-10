// Utilidades de tiempo en zona America/Bogota (UTC-5, sin horario de verano).

const TZ = "America/Bogota";

/** Fecha local (YYYY-MM-DD) en Bogotá para un instante dado. */
export function fechaBogota(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Fin del día operativo: 23:59:59 hora Bogotá del día del instante dado.
 * Vigencia por defecto de la manilla (reingreso permitido el mismo día).
 * Configurable a futuro (pasaportes de temporada, abonos).
 */
export function finDelDiaOperativo(now: Date = new Date()): Date {
  return new Date(`${fechaBogota(now)}T23:59:59-05:00`);
}

/** Inicio del día operativo (00:00:00 hora Bogotá). Ventana para aforo y cuadre del día. */
export function inicioDelDiaOperativo(now: Date = new Date()): Date {
  return new Date(`${fechaBogota(now)}T00:00:00-05:00`);
}

/** Hora local (HH:MM, 24h) en Bogotá para un instante dado. */
export function horaBogota(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
}

/**
 * Fecha AA/MM/DD en Bogotá ("26/12/10"). Acepta un Date, un ISO o un día "YYYY-MM-DD"
 * (este último se toma tal cual, sin correrlo por zona horaria).
 */
export function fechaAMD(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const ymd = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : fechaBogota(typeof d === "string" ? new Date(d) : d);
  return `${ymd.slice(2, 4)}/${ymd.slice(5, 7)}/${ymd.slice(8, 10)}`;
}

/** Fecha corta con día de la semana ("jue, 24 sep"), sin hora — para resúmenes por día. */
export function formatearFechaCortaBogota(d: Date): string {
  return new Intl.DateTimeFormat("es-CO", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" })
    .format(d)
    .replace(/\.$/, "");
}

/** Formatea fecha/hora en Bogotá para mostrar en la manilla. */
export function formatearFechaHoraBogota(d: Date): string {
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: TZ,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

/** Fecha/hora COMPACTA (dd/MM/yy HH:mm) para la manilla angosta (1"). Cabe en el ancho de la banda. */
export function formatearFechaHoraCortaBogota(d: Date): string {
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(d)
    .replace(/,/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
