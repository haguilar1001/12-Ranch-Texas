// Tesorería: cuentas donde está la plata del parque fuera de las taquillas y sus movimientos.
import { fechaAMD } from "@/lib/tiempo";
// Esta parte es PURA (sin base de datos) para poder probarla. Ver modelo CuentaTesoreria.
//
// Reglas:
//  · El saldo de una cuenta = saldo inicial + ingresos − egresos (sin anulados), desde su fecha inicial.
//  · Valores en COP enteros, siempre positivos; el tipo (ingreso/egreso) dice si suma o resta.
//  · Un traslado son dos movimientos (egreso en el origen, ingreso en el destino).
//  · Lo que llega de la taquilla (recaudos en efectivo y ventas electrónicas) se RECIBE una sola vez.

export type TipoCuenta = "caja_general" | "banco" | "billetera" | "caja_menor";
export type TipoMov = "ingreso" | "egreso";
export type CategoriaMov =
  | "recaudo_taquilla" | "venta_electronica" | "comision_bancaria" | "venta_otra" | "abono_cliente"
  | "pago_proveedor" | "gasto" | "traslado" | "aporte_socio" | "ajuste" | "otro";

export const TIPOS_CUENTA: { id: TipoCuenta; label: string; icono: string }[] = [
  { id: "caja_general", label: "Caja general", icono: "🏛️" },
  { id: "banco", label: "Banco", icono: "🏦" },
  { id: "billetera", label: "Billetera (Nequi, Daviplata)", icono: "📱" },
  { id: "caja_menor", label: "Caja menor", icono: "👛" },
];

export const ETIQUETA_CATEGORIA: Record<CategoriaMov, string> = {
  recaudo_taquilla: "Recaudo de taquilla",
  venta_electronica: "Ventas electrónicas de taquilla",
  comision_bancaria: "Comisión bancaria / datáfono",
  venta_otra: "Venta fuera de taquilla",
  abono_cliente: "Abono de cliente",
  pago_proveedor: "Pago a proveedor",
  gasto: "Gasto",
  traslado: "Traslado entre cuentas",
  aporte_socio: "Aporte / préstamo de socio",
  ajuste: "Ajuste de saldo",
  otro: "Otro",
};

/** Categorías que se pueden escoger al registrar un movimiento a mano (las demás las pone la app). */
export const CATEGORIAS_MANUALES: Record<TipoMov, CategoriaMov[]> = {
  ingreso: ["venta_otra", "aporte_socio", "ajuste", "otro"],
  // Los gastos van por Egresos (gasto rápido o factura) para que lleven rubro y lleguen al resultado.
  egreso: ["comision_bancaria", "ajuste", "otro"],
};

export interface MovSaldo { tipo: TipoMov; valor: number; anulado?: boolean; fecha: string }

/** Saldo de una cuenta con sus movimientos; `hasta` (YYYY-MM-DD, inclusive) para el saldo a una fecha. */
export function saldoCuenta(saldoInicial: number, fechaInicial: string, movs: MovSaldo[], hasta?: string): number {
  let s = saldoInicial;
  for (const m of movs) {
    if (m.anulado || m.fecha < fechaInicial || (hasta && m.fecha > hasta)) continue;
    s += m.tipo === "ingreso" ? m.valor : -m.valor;
  }
  return s;
}

/** Extracto: movimientos en orden con el saldo después de cada uno, a partir de un saldo anterior. */
export function extracto<T extends MovSaldo & { creadoEn?: string }>(saldoAnterior: number, movs: T[]): (T & { saldo: number })[] {
  let s = saldoAnterior;
  return [...movs]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.creadoEn ?? "").localeCompare(b.creadoEn ?? ""))
    .map((m) => {
      if (!m.anulado) s += m.tipo === "ingreso" ? m.valor : -m.valor;
      return { ...m, saldo: s };
    });
}

type Res<T> = { ok: true; datos: T } | { ok: false; error: string };
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export interface EntradaMovimiento {
  cuentaId: string; tipo: TipoMov; categoria: CategoriaMov; fecha: string; valor: number;
  concepto: string; tercero?: string; referencia?: string;
}

/** Valida un movimiento escrito a mano. `fechaInicial` es la de la cuenta. */
export function validarMovimiento(e: EntradaMovimiento, hoy: string, fechaInicial: string): Res<EntradaMovimiento> {
  if (!e.cuentaId) return { ok: false, error: "Escoge la cuenta." };
  if (e.tipo !== "ingreso" && e.tipo !== "egreso") return { ok: false, error: "Indica si es ingreso o egreso." };
  if (!CATEGORIAS_MANUALES[e.tipo].includes(e.categoria)) return { ok: false, error: "Escoge qué es el movimiento." };
  const f = validarFecha(e.fecha, hoy, fechaInicial);
  if (f) return { ok: false, error: f };
  if (!Number.isInteger(e.valor) || e.valor <= 0) return { ok: false, error: "El valor debe ser mayor que cero." };
  const concepto = e.concepto?.trim();
  if (!concepto || concepto.length < 3) return { ok: false, error: "Escribe el concepto." };
  return { ok: true, datos: { ...e, concepto, tercero: e.tercero?.trim() || undefined, referencia: e.referencia?.trim() || undefined } };
}

export interface EntradaTraslado { origenId: string; destinoId: string; fecha: string; valor: number; concepto: string; referencia?: string }

export function validarTraslado(e: EntradaTraslado, hoy: string, fechasIniciales: { origen: string; destino: string }): Res<EntradaTraslado> {
  if (!e.origenId || !e.destinoId) return { ok: false, error: "Escoge la cuenta de origen y la de destino." };
  if (e.origenId === e.destinoId) return { ok: false, error: "El origen y el destino deben ser cuentas distintas." };
  const fi = fechasIniciales.origen > fechasIniciales.destino ? fechasIniciales.origen : fechasIniciales.destino;
  const f = validarFecha(e.fecha, hoy, fi);
  if (f) return { ok: false, error: f };
  if (!Number.isInteger(e.valor) || e.valor <= 0) return { ok: false, error: "El valor debe ser mayor que cero." };
  return { ok: true, datos: { ...e, concepto: e.concepto?.trim() || "TRASLADO ENTRE CUENTAS", referencia: e.referencia?.trim() || undefined } };
}

function validarFecha(fecha: string, hoy: string, fechaInicial: string): string | null {
  if (!FECHA.test(fecha ?? "")) return "Fecha inválida.";
  if (fecha > hoy) return "La fecha no puede ser futura.";
  if (fecha < fechaInicial) return `La cuenta lleva saldo desde el ${fechaAMD(fechaInicial)}: la fecha no puede ser anterior.`;
  return null;
}

export interface EntradaCuenta {
  nombre: string; tipo: TipoCuenta; entidad?: string; numero?: string; saldoInicial: number;
  fechaInicial: string; fondoFijo?: number | null; observaciones?: string; orden?: number;
}

export function validarCuenta(e: EntradaCuenta, hoy: string): Res<EntradaCuenta> {
  const nombre = e.nombre?.trim();
  if (!nombre || nombre.length < 3) return { ok: false, error: "Escribe el nombre de la cuenta." };
  if (!TIPOS_CUENTA.some((t) => t.id === e.tipo)) return { ok: false, error: "Escoge el tipo de cuenta." };
  if (!Number.isInteger(e.saldoInicial)) return { ok: false, error: "El saldo inicial debe ser un valor en pesos." };
  if (!FECHA.test(e.fechaInicial ?? "") || e.fechaInicial > hoy) return { ok: false, error: "Fecha del saldo inicial inválida." };
  if ((e.tipo === "banco" || e.tipo === "billetera") && !e.entidad?.trim()) return { ok: false, error: "Indica el banco o la billetera." };
  if (e.tipo === "caja_menor" && (!e.fondoFijo || e.fondoFijo <= 0)) return { ok: false, error: "Indica el valor del fondo fijo de la caja menor." };
  return {
    ok: true,
    datos: {
      ...e, nombre, entidad: e.entidad?.trim() || undefined, numero: e.numero?.trim() || undefined,
      observaciones: e.observaciones?.trim() || undefined, fondoFijo: e.tipo === "caja_menor" ? e.fondoFijo : null,
    },
  };
}

/**
 * Recibir las ventas electrónicas de un día: lo vendido entra completo como ingreso y, si llegó
 * menos (el banco o el datáfono se quedaron una comisión), la diferencia sale como comisión.
 */
export function recepcionVenta(vendido: number, recibido: number): Res<{ ingreso: number; comision: number }> {
  if (!Number.isInteger(recibido) || recibido <= 0) return { ok: false, error: "Indica el valor que llegó a la cuenta." };
  if (recibido > vendido) return { ok: false, error: "Llegó más de lo vendido: revisa el valor o regístralo como otro ingreso." };
  return { ok: true, datos: { ingreso: vendido, comision: vendido - recibido } };
}

export interface PagoDia { medioId: string; dia: string; monto: number; n?: number }

/** Ventas electrónicas por medio y día que aún no se reciben en la cuenta. */
export function ventasPorRecibir(pagos: PagoDia[], recibidos: Set<string>): { medioId: string; dia: string; vendido: number; n: number }[] {
  const acc = new Map<string, { medioId: string; dia: string; vendido: number; n: number }>();
  for (const p of pagos) {
    const k = claveVenta(p.medioId, p.dia);
    if (recibidos.has(k)) continue;
    const a = acc.get(k) ?? { medioId: p.medioId, dia: p.dia, vendido: 0, n: 0 };
    a.vendido += p.monto;
    a.n += p.n ?? 1;
    acc.set(k, a);
  }
  return [...acc.values()].filter((a) => a.vendido > 0).sort((a, b) => a.dia.localeCompare(b.dia) || a.medioId.localeCompare(b.medioId));
}

export const claveVenta = (medioId: string, dia: string) => `${medioId}|${dia}`;
