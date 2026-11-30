// Cuentas por pagar (CXP): retenciones, saldos de facturas, vencimientos y programación de pagos.
// PURO (sin base de datos) para poder probarlo. Las facturas son los Gasto.
//
//  · Total a pagar de una factura = base + IVA − retenciones (lib/gastos/calculo.ts).
//  · Saldo = total − pagos no anulados. Una factura vieja marcada "pagado" sin pagos tiene saldo 0.
//  · Vencimiento = fecha de la factura + días de crédito del proveedor (contado = el mismo día).
//  · Retención = base × tarifa, solo si la base llega a la base mínima (en UVT × valor de la UVT).

export const DIAS_CREDITO: Record<string, number> = { contado: 0, credito_15: 15, credito_30: 30, credito_60: 60 };

export function diasCredito(condicion: string | null | undefined): number {
  return DIAS_CREDITO[condicion ?? ""] ?? 0;
}

/** Suma días a una fecha YYYY-MM-DD. */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export const vencimientoSegun = (fecha: string, condicion: string | null | undefined) => sumarDias(fecha, diasCredito(condicion));

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

export interface Concepto { tarifaPbs: number; baseMinimaUvt: number }

/** Retención de una base con un concepto. `uvt` = valor de la UVT del año. */
export function calcularRetencion(base: number, concepto: Concepto | null | undefined, uvt: number): number {
  if (!concepto || base <= 0 || concepto.tarifaPbs <= 0) return 0;
  if (base < concepto.baseMinimaUvt * uvt) return 0;
  return Math.round((base * concepto.tarifaPbs) / 10_000);
}

export const tarifaTexto = (pbs: number) => `${(pbs / 100).toLocaleString("es-CO", { maximumFractionDigits: 2 })}%`;

export interface FacturaSaldo { total: number; estado: string; pagos: { valor: number; anulado?: boolean }[] }

export function pagadoFactura(f: FacturaSaldo): number {
  return f.pagos.filter((p) => !p.anulado).reduce((t, p) => t + p.valor, 0);
}

export function saldoFactura(f: FacturaSaldo): number {
  if (f.estado === "anulado") return 0;
  const pagado = pagadoFactura(f);
  // Facturas de antes de CXP marcadas pagadas sin registrar el pago.
  if (f.estado === "pagado" && pagado === 0) return 0;
  return Math.max(0, f.total - pagado);
}

export type Tramo = "vencida" | "hoy" | "semana" | "quincena" | "despues";
export const TRAMOS: { id: Tramo; label: string; clase: string }[] = [
  { id: "vencida", label: "Vencidas", clase: "bg-red-50 border-red-300 text-red-800" },
  { id: "hoy", label: "Vencen hoy", clase: "bg-amber-50 border-amber-300 text-amber-900" },
  { id: "semana", label: "Próximos 7 días", clase: "bg-yellow-50 border-yellow-200 text-yellow-900" },
  { id: "quincena", label: "8 a 15 días", clase: "bg-white border-ranch-marron/15 text-ranch-marron" },
  { id: "despues", label: "Más adelante", clase: "bg-white border-ranch-marron/15 text-ranch-marron/70" },
];

/** En qué tramo cae una factura según su vencimiento (sin vencimiento = vence el día de la factura). */
export function tramo(vence: string, hoy: string): Tramo {
  const d = diasEntre(hoy, vence);
  if (d < 0) return "vencida";
  if (d === 0) return "hoy";
  if (d <= 7) return "semana";
  if (d <= 15) return "quincena";
  return "despues";
}

/** Totales por tramo para las alertas. */
export function resumenVencimientos(facturas: { vence: string; saldo: number }[], hoy: string): Record<Tramo, { n: number; total: number }> {
  const r = Object.fromEntries(TRAMOS.map((t) => [t.id, { n: 0, total: 0 }])) as Record<Tramo, { n: number; total: number }>;
  for (const f of facturas) {
    if (f.saldo <= 0) continue;
    const t = r[tramo(f.vence, hoy)];
    t.n += 1;
    t.total += f.saldo;
  }
  return r;
}

type Res<T> = { ok: true; datos: T } | { ok: false; error: string };

export interface EntradaPago { gastoId: string; cuentaId: string; fecha: string; valor: number; referencia?: string }

export function validarPago(e: EntradaPago, saldo: number, hoy: string, fechaInicialCuenta: string): Res<EntradaPago> {
  if (!e.cuentaId) return { ok: false, error: "Escoge la cuenta de la que sale el pago." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha ?? "") || e.fecha > hoy) return { ok: false, error: "Fecha de pago inválida." };
  if (e.fecha < fechaInicialCuenta) return { ok: false, error: `La cuenta lleva saldo desde el ${fechaInicialCuenta}.` };
  if (saldo <= 0) return { ok: false, error: "La factura no tiene saldo por pagar." };
  if (!Number.isInteger(e.valor) || e.valor <= 0) return { ok: false, error: "El valor debe ser mayor que cero." };
  if (e.valor > saldo) return { ok: false, error: "El pago es mayor que el saldo de la factura." };
  return { ok: true, datos: { ...e, referencia: e.referencia?.trim() || undefined } };
}

export interface FilaRetencion { concepto: string; tipo: "retefuente" | "reteica"; base: number; valor: number }

/** Resumen de retenciones practicadas en un periodo, por concepto, para declarar. */
export function resumenRetenciones(filas: FilaRetencion[]): { tipo: "retefuente" | "reteica"; concepto: string; base: number; valor: number; n: number }[] {
  const acc = new Map<string, { tipo: "retefuente" | "reteica"; concepto: string; base: number; valor: number; n: number }>();
  for (const f of filas) {
    if (!f.valor) continue;
    const k = `${f.tipo}|${f.concepto}`;
    const a = acc.get(k) ?? { tipo: f.tipo, concepto: f.concepto, base: 0, valor: 0, n: 0 };
    a.base += f.base;
    a.valor += f.valor;
    a.n += 1;
    acc.set(k, a);
  }
  return [...acc.values()].sort((a, b) => a.tipo.localeCompare(b.tipo) || b.valor - a.valor);
}
