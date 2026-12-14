// Kardex de un alimento en un período: existencia inicial, entradas, salidas, ajuste por
// conteo físico y existencia final, más el detalle con el saldo después de cada línea.
// Usa la MISMA regla que la existencia (lib/animales/existencia.ts): el ajuste FIJA el
// saldo, así que aquí se muestra como la diferencia contra lo que decía el sistema.
// Puro: todo en unidad base (g/ml/unidad).

import type { TipoMovimientoAlimento } from "./existencia";

export interface MovKardex {
  tipo: TipoMovimientoAlimento;
  cantidad_base: number;
  fecha: Date;
  creado_en?: Date;
  motivo?: string | null;
  /** Viene de una entrega de la bitácora (se agrupa por día como "Consumo"). */
  consumo?: boolean;
  /** Día en Bogotá (YYYY-MM-DD) de la fecha: lo calcula quien llama. */
  dia: string;
  /** Texto libre para la línea: a qué animal/grupo, recinto, franja, factura… */
  detalle?: string | null;
  /** Quién lo registró (o "Automático"). */
  quien?: string | null;
}

export interface LineaKardex {
  dia: string;
  /** Fecha y hora del movimiento (la primera del día si se agrupó el consumo). */
  fecha: Date;
  /** Cuándo se registró en el sistema. */
  creado_en: Date | null;
  tipo: TipoMovimientoAlimento;
  detalle: string | null;
  quien: string | null;
  concepto: string;
  entrada: number;
  salida: number;
  /** Diferencia del conteo físico contra el sistema (+ sobró, − faltó). */
  ajuste: number;
  saldo: number;
}

export interface ResumenKardex {
  inicial: number;
  entradas: number;
  salidas: number;
  ajuste: number;
  final: number;
  lineas: LineaKardex[];
}

const orden = (a: MovKardex, b: MovKardex) =>
  a.fecha.getTime() - b.fecha.getTime() || (a.creado_en?.getTime() ?? 0) - (b.creado_en?.getTime() ?? 0);

/**
 * Kardex de [inicio, fin), una línea por movimiento con su fecha y hora. Con `agruparConsumo`,
 * las entregas a los animales de un mismo día salen en una sola línea.
 */
export function kardexAlimento(movs: MovKardex[], inicio: Date, fin: Date, opciones: { agruparConsumo?: boolean } = {}): ResumenKardex {
  const todos = [...movs].sort(orden);
  let saldo = 0;
  const aplicar = (m: MovKardex) => {
    const antes = saldo;
    if (m.tipo === "ajuste") saldo = m.cantidad_base;
    else if (m.tipo === "entrada") saldo += m.cantidad_base;
    else saldo -= m.cantidad_base;
    return saldo - antes;
  };
  for (const m of todos) if (m.fecha < inicio) aplicar(m);
  const r: ResumenKardex = { inicial: saldo, entradas: 0, salidas: 0, ajuste: 0, final: saldo, lineas: [] };

  for (const m of todos) {
    if (m.fecha < inicio || m.fecha >= fin) continue;
    const delta = aplicar(m);
    if (m.tipo === "entrada") r.entradas += m.cantidad_base;
    else if (m.tipo === "salida") r.salidas += m.cantidad_base;
    else r.ajuste += delta;

    const ultima = r.lineas.at(-1);
    if (opciones.agruparConsumo && m.tipo === "salida" && m.consumo && ultima && ultima.dia === m.dia && ultima.concepto === "Consumo de los animales") {
      ultima.salida += m.cantidad_base;
      ultima.saldo = saldo;
      continue;
    }
    r.lineas.push({
      dia: m.dia,
      fecha: m.fecha,
      creado_en: m.creado_en ?? null,
      tipo: m.tipo,
      detalle: m.detalle ?? null,
      quien: m.quien ?? null,
      concepto: m.tipo === "salida" && m.consumo ? "Consumo de los animales"
        : m.motivo?.trim() || (m.tipo === "entrada" ? "Entrada" : m.tipo === "salida" ? "Salida" : "Conteo físico"),
      entrada: m.tipo === "entrada" ? m.cantidad_base : 0,
      salida: m.tipo === "salida" ? m.cantidad_base : 0,
      ajuste: m.tipo === "ajuste" ? delta : 0,
      saldo,
    });
  }
  r.final = saldo;
  return r;
}
