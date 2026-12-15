// Consumo mensual de alimento por grupo, según las dietas vigentes (mes de 30 días).
// Pura: recibe las raciones ya calculadas y agrupa; la usan la pantalla y el Excel.

import { baseporUnidadCompra, unidadBase, type AlimentoUnidad } from "@/lib/animales/unidades";

export type Agrupacion = "categoria" | "grupo";

export interface RacionConsumo {
  categoria: string;
  /** Animal o grupo de la ración; null = ración de toda la categoría. */
  grupo: string | null;
  alimentoId: string;
  alimento: AlimentoUnidad & { nombre: string };
  diarioBase: number;
  costoMes: number;
}

export interface LineaConsumo {
  alimentoId: string;
  alimento: AlimentoUnidad & { nombre: string };
  mesBase: number;
  /** Cantidad en unidad de compra (bultos, pacas…); null si el alimento no tiene equivalencia. */
  mesCompra: number | null;
  /** kg, L o und al mes. */
  mesPeso: number;
  unidadPeso: "kg" | "L" | "und";
  costoMes: number;
}

export interface GrupoConsumo { nombre: string; categoria: string; lineas: LineaConsumo[]; costoMes: number }

function linea(alimentoId: string, alimento: RacionConsumo["alimento"], mesBase: number, costoMes: number): LineaConsumo {
  const porCompra = baseporUnidadCompra(alimento);
  const ub = unidadBase(alimento);
  return {
    alimentoId, alimento, mesBase, costoMes,
    mesCompra: porCompra ? Math.round((mesBase / porCompra) * 100) / 100 : null,
    mesPeso: ub === "und" ? Math.round(mesBase) : Math.round(mesBase / 10) / 100,
    unidadPeso: ub === "und" ? "und" : ub === "ml" ? "L" : "kg",
  };
}

function sumarPorAlimento(items: RacionConsumo[]): LineaConsumo[] {
  const m = new Map<string, { alimento: RacionConsumo["alimento"]; base: number; costo: number }>();
  for (const x of items) {
    const a = m.get(x.alimentoId) ?? { alimento: x.alimento, base: 0, costo: 0 };
    a.base += x.diarioBase * 30;
    a.costo += x.costoMes;
    m.set(x.alimentoId, a);
  }
  return [...m.entries()]
    .map(([id, a]) => linea(id, a.alimento, a.base, Math.round(a.costo)))
    .filter((l) => l.mesBase > 0 || l.costoMes > 0)
    .sort((a, b) => a.alimento.nombre.localeCompare(b.alimento.nombre));
}

/** Agrupa por categoría (EQUINOS, GALLINAS…) o por animal/grupo, y suma el total por alimento. */
export function consumoMensual(items: RacionConsumo[], agrupar: Agrupacion) {
  const grupos = new Map<string, { nombre: string; categoria: string; items: RacionConsumo[] }>();
  for (const x of items) {
    const nombre = agrupar === "categoria" ? x.categoria : (x.grupo ?? `${x.categoria} (toda la categoría)`);
    const clave = `${x.categoria}|${nombre}`;
    const g = grupos.get(clave) ?? { nombre, categoria: x.categoria, items: [] };
    g.items.push(x);
    grupos.set(clave, g);
  }
  const lista: GrupoConsumo[] = [...grupos.values()]
    .map((g) => {
      const lineas = sumarPorAlimento(g.items);
      return { nombre: g.nombre, categoria: g.categoria, lineas, costoMes: lineas.reduce((t, l) => t + l.costoMes, 0) };
    })
    .filter((g) => g.lineas.length > 0)
    .sort((a, b) => a.categoria.localeCompare(b.categoria) || a.nombre.localeCompare(b.nombre));
  const porAlimento = sumarPorAlimento(items);
  return { grupos: lista, porAlimento, costoMes: porAlimento.reduce((t, l) => t + l.costoMes, 0) };
}
