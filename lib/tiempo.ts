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
  let ymd: string;
  if (typeof d === "string") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) ymd = d;
    else {
      const t = new Date(d);
      if (Number.isNaN(t.getTime())) return d; // ya formateada ("26/12/10") o texto libre: se deja tal cual
      ymd = fechaBogota(t);
    }
  } else {
    if (Number.isNaN(d.getTime())) return "—";
    ymd = fechaBogota(d);
  }
  return `${ymd.slice(2, 4)}/${ymd.slice(5, 7)}/${ymd.slice(8, 10)}`;
}

/** Fecha y hora "AA/MM/DD HH:mm" (24h) en Bogotá ("26/12/10 14:35"). Un día "YYYY-MM-DD" sin hora sale solo como AA/MM/DD. */
export function fechaHoraAMD(d: Date | string | null | undefined): string {
  if (!d) return "—";
  if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)) return fechaAMD(d);
  const f = typeof d === "string" ? new Date(d) : d;
  return `${fechaAMD(f)} ${horaBogota(f)}`;
}

const DIAS_CORTOS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

/** Día de la semana corto en español ("jue") para un día "YYYY-MM-DD" o un instante (en Bogotá). */
export function diaSemanaCorto(d: Date | string): string {
  const ymd = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : fechaBogota(typeof d === "string" ? new Date(d) : d);
  return DIAS_CORTOS[new Date(`${ymd}T12:00:00Z`).getUTCDay()];
}

/** Fecha con día de la semana corto ("jue 26/12/10"). Acepta Date, ISO o "YYYY-MM-DD". */
export function fechaSemanaAMD(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return `${diaSemanaCorto(d)} ${fechaAMD(d)}`;
}

/** Fecha con día de la semana ("jue 26/12/10"), sin hora — para resúmenes por día. */
export function formatearFechaCortaBogota(d: Date): string {
  return fechaSemanaAMD(d);
}

/** Fecha y hora en Bogotá para mostrar ("26/12/10 14:35", AA/MM/DD, 24h). */
export function formatearFechaHoraBogota(d: Date): string {
  return fechaHoraAMD(d);
}

/** Fecha/hora COMPACTA ("26/12/10 14:35") para la manilla angosta (1"). Cabe en el ancho de la banda. */
export function formatearFechaHoraCortaBogota(d: Date): string {
  return fechaHoraAMD(d);
}
