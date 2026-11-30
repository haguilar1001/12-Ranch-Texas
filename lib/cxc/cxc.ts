// Cuentas por cobrar (cartera). PURO (sin base de datos) para poder probarlo.
//
//  · Saldo de una cuenta = valor − aplicaciones de abonos (no anuladas).
//  · Un abono se cruza contra las cuentas del cliente, primero la que vence antes; lo que sobra
//    queda A FAVOR del cliente (anticipo) y se cruza cuando aparezca una cuenta nueva.
//  · Edades de cartera por días de vencida: al día, 1-30, 31-60, 61-90, más de 90.
//  · Arriendos: cada mes desde el inicio del contrato tiene su cuota (periodo YYYY-MM).

export const sumarDias = (fecha: string, n: number) => {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);

export interface Aplicacion { valor: number; anulada?: boolean }
export const aplicado = (aps: Aplicacion[]) => aps.filter((a) => !a.anulada).reduce((t, a) => t + a.valor, 0);
export const saldoCuenta = (valor: number, estado: string, aps: Aplicacion[]) => (estado === "anulada" ? 0 : Math.max(0, valor - aplicado(aps)));

/** Cruza `disponible` contra las cuentas (la que vence primero, primero). Devuelve qué se aplica a cada una y lo que sobra. */
export function aplicarAbono(disponible: number, cuentas: { id: string; vence: string; saldo: number }[]): { aplicaciones: { cuentaId: string; valor: number }[]; sobrante: number } {
  let resto = disponible;
  const aplicaciones: { cuentaId: string; valor: number }[] = [];
  for (const c of [...cuentas].filter((x) => x.saldo > 0).sort((a, b) => a.vence.localeCompare(b.vence))) {
    if (resto <= 0) break;
    const v = Math.min(resto, c.saldo);
    aplicaciones.push({ cuentaId: c.id, valor: v });
    resto -= v;
  }
  return { aplicaciones, sobrante: resto };
}

export type Edad = "al_dia" | "d1_30" | "d31_60" | "d61_90" | "mas_90";
export const EDADES: { id: Edad; label: string; clase: string }[] = [
  { id: "al_dia", label: "Al día", clase: "border-ranch-marron/15 bg-white text-ranch-marron" },
  { id: "d1_30", label: "Vencida 1-30 días", clase: "border-yellow-200 bg-yellow-50 text-yellow-900" },
  { id: "d31_60", label: "31-60 días", clase: "border-amber-300 bg-amber-50 text-amber-900" },
  { id: "d61_90", label: "61-90 días", clase: "border-orange-300 bg-orange-50 text-orange-900" },
  { id: "mas_90", label: "Más de 90 días", clase: "border-red-300 bg-red-50 text-red-800" },
];

export function edad(vence: string, hoy: string): Edad {
  const d = diasEntre(vence, hoy);
  if (d <= 0) return "al_dia";
  if (d <= 30) return "d1_30";
  if (d <= 60) return "d31_60";
  if (d <= 90) return "d61_90";
  return "mas_90";
}

export function resumenEdades(cuentas: { vence: string; saldo: number }[], hoy: string): Record<Edad, { n: number; total: number }> {
  const r = Object.fromEntries(EDADES.map((e) => [e.id, { n: 0, total: 0 }])) as Record<Edad, { n: number; total: number }>;
  for (const c of cuentas) {
    if (c.saldo <= 0) continue;
    const e = r[edad(c.vence, hoy)];
    e.n += 1;
    e.total += c.saldo;
  }
  return r;
}

const mesSiguiente = (p: string) => { const [a, m] = p.split("-").map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`; };

/** Periodos (YYYY-MM) de un contrato de arriendo que ya debieron cobrarse y aún no tienen cuenta. */
export function cuotasPendientes(c: { desde: string; hasta: string | null; diaCobro: number; activo: boolean }, hoy: string, yaGenerados: Set<string>): { periodo: string; fecha: string }[] {
  if (!c.activo) return [];
  const out: { periodo: string; fecha: string }[] = [];
  const dia = Math.min(Math.max(c.diaCobro, 1), 28);
  for (let p = c.desde.slice(0, 7); p <= hoy.slice(0, 7); p = mesSiguiente(p)) {
    const fecha = `${p}-${String(dia).padStart(2, "0")}`;
    if (fecha > hoy) break;
    if (c.hasta && fecha > c.hasta) break;
    if (fecha < c.desde && p === c.desde.slice(0, 7)) {
      // Si el contrato arranca después del día de cobro, ese primer mes se cobra el día de inicio.
      if (!yaGenerados.has(p)) out.push({ periodo: p, fecha: c.desde });
      continue;
    }
    if (!yaGenerados.has(p)) out.push({ periodo: p, fecha });
  }
  return out;
}

type Res<T> = { ok: true; datos: T } | { ok: false; error: string };
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function validarAbono(e: { clienteId: string; fecha: string; valor: number; cuentaId: string | null }, hoy: string, hayCuentas: boolean, fechaInicialCuenta: string | null): Res<null> {
  if (!e.clienteId) return { ok: false, error: "Escoge el cliente." };
  if (!FECHA.test(e.fecha ?? "") || e.fecha > hoy) return { ok: false, error: "Fecha inválida." };
  if (!Number.isInteger(e.valor) || e.valor <= 0) return { ok: false, error: "El valor debe ser mayor que cero." };
  if (hayCuentas && !e.cuentaId) return { ok: false, error: "Escoge la cuenta de tesorería a la que entró la plata." };
  if (fechaInicialCuenta && e.fecha < fechaInicialCuenta) return { ok: false, error: `La cuenta lleva saldo desde el ${fechaInicialCuenta}.` };
  return { ok: true, datos: null };
}

export function validarCuentaManual(e: { clienteId: string; fecha: string; vence: string; concepto: string; valor: number }, hoy: string): Res<null> {
  if (!e.clienteId) return { ok: false, error: "Escoge el cliente." };
  if (!FECHA.test(e.fecha ?? "") || e.fecha > hoy) return { ok: false, error: "Fecha inválida." };
  if (!FECHA.test(e.vence ?? "") || e.vence < e.fecha) return { ok: false, error: "El vencimiento no puede ser antes de la fecha." };
  if ((e.concepto ?? "").trim().length < 3) return { ok: false, error: "Escribe el concepto." };
  if (!Number.isInteger(e.valor) || e.valor <= 0) return { ok: false, error: "El valor debe ser mayor que cero." };
  return { ok: true, datos: null };
}

export function validarContrato(e: { clienteId: string; descripcion: string; cuota: number; diaCobro: number; desde: string; hasta: string | null }): Res<null> {
  if (!e.clienteId) return { ok: false, error: "Escoge el arrendatario." };
  if ((e.descripcion ?? "").trim().length < 3) return { ok: false, error: "Describe qué se arrienda (local, espacio…)." };
  if (!Number.isInteger(e.cuota) || e.cuota <= 0) return { ok: false, error: "La cuota debe ser mayor que cero." };
  if (!Number.isInteger(e.diaCobro) || e.diaCobro < 1 || e.diaCobro > 28) return { ok: false, error: "El día de cobro va de 1 a 28." };
  if (!FECHA.test(e.desde ?? "")) return { ok: false, error: "Fecha de inicio inválida." };
  if (e.hasta && (!FECHA.test(e.hasta) || e.hasta < e.desde)) return { ok: false, error: "La fecha final no puede ser antes del inicio." };
  return { ok: true, datos: null };
}

/** NIT solo con números (sin dígito de verificación separado por guion se deja tal cual los números). */
export const limpiarNit = (nit: string | null | undefined) => (nit ?? "").replace(/[^\dK]/gi, "") || null;
