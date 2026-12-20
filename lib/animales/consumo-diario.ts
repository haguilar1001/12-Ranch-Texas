// Consumo DIARIO por animal (o grupo) de cada alimento, según las dietas vigentes: kilos,
// unidad de compra y pesos por día y por mes, con subtotal por alimento y autonomía de bodega.
// Puro: sin base de datos.
import { baseporUnidadCompra, costoCOP, unidadBase, type AlimentoUnidad } from "./unidades";

export type AlimentoDiario = AlimentoUnidad & { id: string; nombre: string; existencia_base: number | null };

export interface RacionDiaria {
  destino: string;
  categoria: string;
  cabezas: number;
  alimento: AlimentoDiario;
  diarioBase: number;
  suplemento: boolean;
}

export interface LineaDiaria {
  destino: string;
  categoria: string;
  cabezas: number;
  suplemento: boolean;
  /** Kilos (o litros, o unidades) por día. */
  pesoDia: number;
  /** En unidad de compra (bultos, pacas…); null si no hay equivalencia. */
  compraDia: number | null;
  costoDia: number;
  costoMes: number;
}

export interface AlimentoConsumoDiario {
  alimento: AlimentoDiario;
  unidadPeso: "kg" | "L" | "und";
  lineas: LineaDiaria[];
  pesoDia: number;
  compraDia: number | null;
  costoDia: number;
  costoMes: number;
  /** Lo que hay en bodega, en unidad de compra (o peso si no hay equivalencia). */
  existencia: number | null;
  /** Días que alcanza la bodega; null si no se sabe. */
  autonomia: number | null;
}

const DIAS_MES = 30;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function consumoDiario(raciones: RacionDiaria[]): { alimentos: AlimentoConsumoDiario[]; costoDia: number; costoMes: number } {
  const mapa = new Map<string, AlimentoConsumoDiario & { base: number; lineasBase: Map<string, LineaDiaria & { base: number }> }>();
  for (const r of raciones) {
    if (!(r.diarioBase > 0)) continue;
    const u = unidadBase(r.alimento);
    let a = mapa.get(r.alimento.id);
    if (!a) {
      a = { alimento: r.alimento, unidadPeso: u === "ml" ? "L" : u === "und" ? "und" : "kg", lineas: [], pesoDia: 0, compraDia: null, costoDia: 0, costoMes: 0, existencia: null, autonomia: null, base: 0, lineasBase: new Map() };
      mapa.set(r.alimento.id, a);
    }
    a.base += r.diarioBase;
    const clave = `${r.suplemento ? "s" : "d"}|${r.destino}`;
    const l = a.lineasBase.get(clave);
    if (l) l.base += r.diarioBase;
    else a.lineasBase.set(clave, { destino: r.destino, categoria: r.categoria, cabezas: r.cabezas, suplemento: r.suplemento, pesoDia: 0, compraDia: null, costoDia: 0, costoMes: 0, base: r.diarioBase });
  }
  const alimentos = [...mapa.values()].map((a) => {
    const por = baseporUnidadCompra(a.alimento);
    const factor = a.unidadPeso === "und" ? 1 : 1000;
    const fila = (base: number) => {
      const costoDia = costoCOP(base, a.alimento) ?? 0;
      return { pesoDia: r2(base / factor), compraDia: por ? r2(base / por) : null, costoDia, costoMes: costoDia * DIAS_MES };
    };
    const lineas = [...a.lineasBase.values()]
      .map(({ base, ...l }) => ({ ...l, ...fila(base) }))
      .sort((x, y) => y.pesoDia - x.pesoDia || x.destino.localeCompare(y.destino, "es"));
    const ex = a.alimento.existencia_base;
    return {
      alimento: a.alimento, unidadPeso: a.unidadPeso, lineas,
      ...fila(a.base),
      existencia: ex === null ? null : r2(Math.max(0, ex) / (por ?? factor)),
      autonomia: ex === null || a.base <= 0 ? null : Math.floor(Math.max(0, ex) / a.base),
    };
  }).sort((x, y) => x.alimento.nombre.localeCompare(y.alimento.nombre, "es"));
  const costoDia = alimentos.reduce((t, a) => t + a.costoDia, 0);
  return { alimentos, costoDia, costoMes: costoDia * DIAS_MES };
}
