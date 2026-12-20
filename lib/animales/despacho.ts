// Despacho de alimentos del día: lo que la bodega le entrega a los jornaleros, según la planilla
// (dietas y suplementos vigentes ese día), por turno y en total. Puro: sin base de datos.
import { teoricoEnFranja, type RacionPlanilla } from "./planilla";
import { suplementoAplicaEnTurno } from "./vigencia";
import { TODAS_LAS_FRANJAS, type Franja } from "./auto-alimentacion";
import { textoConsumo, unidadBase, type AlimentoUnidad } from "./unidades";
import { formatearNumero } from "@/lib/dinero/numero";

/** Para la bodega: kilos (o litros) con un decimal; lo que va por paca, en pacas. */
export function textoDespacho(base: number, alimento: AlimentoUnidad): string {
  if (!base) return "—";
  if (alimento.consumo_en_unidad_compra && alimento.equivalencia_g) return textoConsumo(base, alimento);
  const u = unidadBase(alimento);
  if (u === "und") return `${formatearNumero(base, { max: 0 })} und`;
  return `${formatearNumero(base / 1000, { max: 1 })} ${u === "ml" ? "L" : "kg"}`;
}

/** Para la hoja del jornalero: gramos (o ml, o unidades) enteros; lo que va por paca, en pacas. */
export function textoEntrega(base: number, alimento: AlimentoUnidad): string {
  if (alimento.consumo_en_unidad_compra && alimento.equivalencia_g) return textoConsumo(base, alimento);
  const u = unidadBase(alimento);
  return `${formatearNumero(Math.round(base), { max: 0 })} ${u}`;
}

const MESES_ENTREGA = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** "Diciembre 20" */
export function diaEntrega(fecha: string): string {
  const m = MESES_ENTREGA[Number(fecha.slice(5, 7)) - 1];
  return `${m[0].toUpperCase()}${m.slice(1)} ${Number(fecha.slice(8, 10))}`;
}

export type RacionDespacho = RacionPlanilla & {
  alimento: AlimentoUnidad & { id: string; nombre: string };
  existencia: number | null;
  suplemento: boolean;
  creado_en: Date;
};

export interface AlimentoDespacho {
  alimento_id: string;
  alimento: AlimentoUnidad & { id: string; nombre: string };
  /** En unidad base (g), por turno. */
  porTurno: Record<Franja, number>;
  total: number;
  existencia: number | null;
  /** La bodega no alcanza para el día. */
  falta: boolean;
}

export interface LineaDespacho {
  categoria: string;
  /** Cuántos animales o grupos de la categoría reciben ese alimento en el turno. */
  destinos: number;
  alimento: AlimentoUnidad & { id: string; nombre: string };
  base: number;
  suplemento: boolean;
}

export interface Despacho {
  fecha: string;
  alimentos: AlimentoDespacho[];
  turnos: Array<{ franja: Franja; lineas: LineaDespacho[] }>;
}

export function armarDespacho(raciones: RacionDespacho[], fecha: string): Despacho {
  const porAlimento = new Map<string, AlimentoDespacho>();
  const turnos = TODAS_LAS_FRANJAS.map((franja) => {
    const lineas = new Map<string, LineaDespacho>();
    for (const r of raciones) {
      const t = teoricoEnFranja(r, franja);
      if (t === null || t <= 0) continue;
      if (r.suplemento && !suplementoAplicaEnTurno(r.creado_en, fecha, franja)) continue;
      // Por categoría: el jornalero recibe el total de su categoría; el reparto animal por animal
      // está en la planilla. Los suplementos (fuera de dieta) van en línea aparte.
      const clave = `${r.suplemento ? "s" : "d"}|${r.categoria}|${r.alimento.id}`;
      const l = lineas.get(clave);
      if (l) { l.base += t; l.destinos += 1; }
      else lineas.set(clave, { categoria: r.categoria, destinos: 1, alimento: r.alimento, base: t, suplemento: r.suplemento });

      let a = porAlimento.get(r.alimento.id);
      if (!a) {
        a = { alimento_id: r.alimento.id, alimento: r.alimento, porTurno: { "07:00": 0, "12:00": 0, "16:00": 0 }, total: 0, existencia: r.existencia, falta: false };
        porAlimento.set(r.alimento.id, a);
      }
      a.porTurno[franja] += t;
      a.total += t;
    }
    const orden = [...lineas.values()].sort((x, y) =>
      x.categoria.localeCompare(y.categoria, "es") || Number(x.suplemento) - Number(y.suplemento) || x.alimento.nombre.localeCompare(y.alimento.nombre, "es"));
    return { franja, lineas: orden };
  }).filter((t) => t.lineas.length > 0);

  const alimentos = [...porAlimento.values()]
    .map((a) => ({ ...a, falta: a.existencia !== null && a.existencia < a.total }))
    .sort((x, y) => x.alimento.nombre.localeCompare(y.alimento.nombre, "es"));
  return { fecha, alimentos, turnos };
}
