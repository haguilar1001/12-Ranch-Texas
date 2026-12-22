// Bonos empresariales: cálculos puros de pantalla y reportes (sin base de datos).
import type { EstadoBono } from "./bonos";

/** Lo mínimo de una línea que necesitan estos cálculos (LineaBonoVista lo cumple). */
export interface LineaReporte {
  cliente: string; anio: number; lote: number; paquete: string; descripcion: string | null; entregaNumero: number;
  fechaEntrega: string; vence: string; cerrada: boolean; anulada: boolean;
  cantidad: number; redimido: number; vencido: number; saldo: number;
  valorParque: number; valorRestaurante: number; estado: EstadoBono;
  /** Descuento de parque por bono, ya restado de `valorParque`. */
  descuentoParque: number;
}

export interface PrevisualCierre {
  lineas: number; entregas: number; cantidad: number; valorParque: number; valorRestaurante: number;
  detalle: { cliente: string; anio: number; lote: number; paquete: string; vence: string; cantidad: number; valorParque: number; valorRestaurante: number }[];
}

/**
 * Qué cerraría cerrarVencidos(hoy): líneas con saldo de entregas activas, no cerradas, cuya
 * vigencia ya pasó (vence < hoy). Mismo criterio que la función de base de datos.
 */
export function previsualizarCierre(lineas: (LineaReporte & { entregaId?: string })[], hoy: string): PrevisualCierre {
  const afectadas = lineas.filter((l) => !l.anulada && !l.cerrada && l.vence < hoy && l.saldo > 0);
  const detalle = afectadas.map((l) => ({
    cliente: l.cliente, anio: l.anio, lote: l.lote, paquete: l.paquete, vence: l.vence,
    cantidad: l.saldo, valorParque: l.saldo * l.valorParque, valorRestaurante: l.saldo * l.valorRestaurante,
  }));
  return {
    lineas: detalle.length,
    entregas: new Set(afectadas.map((l) => l.entregaId ?? `${l.anio}-${l.lote}-${l.entregaNumero}`)).size,
    cantidad: detalle.reduce((t, d) => t + d.cantidad, 0),
    valorParque: detalle.reduce((t, d) => t + d.valorParque, 0),
    valorRestaurante: detalle.reduce((t, d) => t + d.valorRestaurante, 0),
    detalle,
  };
}

/** Bonos que vencen en `dias` días o menos (estado "por vencer") y lo que representan. */
export function porVencer(lineas: LineaReporte[]) {
  const ls = lineas.filter((l) => l.estado === "por_vencer" && l.saldo > 0);
  return { cantidad: ls.reduce((t, l) => t + l.saldo, 0), valor: ls.reduce((t, l) => t + l.saldo * (l.valorParque + l.valorRestaurante), 0) };
}

export const ETIQUETA_ESTADO: Record<EstadoBono, string> = {
  vigente: "Vigente", por_vencer: "Por vencer", vencido: "Vencido", agotado: "Redimido todo", anulado: "Anulado",
};

/** Filas del Excel de saldos: una por línea de entrega, con valores del saldo en pesos. */
export function filasSaldoExcel(lineas: LineaReporte[]): (string | number | null)[][] {
  const filas: (string | number | null)[][] = [[
    "Empresa", "Año", "Lote", "Entrega N.°", "Paquete", "Descripción", "Fecha entrega", "Vence", "Estado",
    "Entregados", "Redimidos", "Vencidos", "Saldo", "Valor unit. parque", "Valor unit. restaurante", "Saldo $ parque", "Saldo $ restaurante", "Descuento unit. parque (ya restado)",
  ]];
  const t = { e: 0, r: 0, v: 0, s: 0, sp: 0, sr: 0 };
  for (const l of lineas) {
    const sp = l.saldo * l.valorParque, sr = l.saldo * l.valorRestaurante;
    filas.push([l.cliente, l.anio, l.lote, l.entregaNumero, l.paquete, l.descripcion, l.fechaEntrega, l.vence, ETIQUETA_ESTADO[l.estado], l.cantidad, l.redimido, l.vencido, l.saldo, l.valorParque, l.valorRestaurante, sp, sr, l.descuentoParque]);
    if (!l.anulada) { t.e += l.cantidad; t.r += l.redimido; t.v += l.vencido; t.s += l.saldo; t.sp += sp; t.sr += sr; }
  }
  filas.push([]);
  filas.push(["TOTAL", null, null, null, null, null, null, null, null, t.e, t.r, t.v, t.s, null, null, t.sp, t.sr]);
  return filas;
}

/** Resumen por una clave (empresa, lote o paquete) para las hojas agregadas del Excel. */
export function filasAgrupadasExcel(lineas: LineaReporte[], titulos: string[], clave: (l: LineaReporte) => (string | number)[]) {
  const m = new Map<string, { k: (string | number)[]; e: number; r: number; v: number; s: number; sp: number; sr: number }>();
  for (const l of lineas) {
    if (l.anulada) continue;
    const k = clave(l), id = k.join("|");
    const x = m.get(id) ?? { k, e: 0, r: 0, v: 0, s: 0, sp: 0, sr: 0 };
    x.e += l.cantidad; x.r += l.redimido; x.v += l.vencido; x.s += l.saldo; x.sp += l.saldo * l.valorParque; x.sr += l.saldo * l.valorRestaurante;
    m.set(id, x);
  }
  const filas: (string | number | null)[][] = [[...titulos, "Entregados", "Redimidos", "Vencidos", "Saldo", "Saldo $ parque", "Saldo $ restaurante"]];
  for (const x of m.values()) filas.push([...x.k, x.e, x.r, x.v, x.s, x.sp, x.sr]);
  return filas;
}
