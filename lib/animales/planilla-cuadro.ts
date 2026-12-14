// La planilla de un turno en forma de CUADRO: una fila por animal o grupo (destino) y una
// columna por alimento. Funciones puras, sin base de datos, para poder probarlas.

export interface FilaCuadro {
  racion_id: string;
  /** Identifica al destino: el animal/grupo, o la categoría completa. */
  destino_key: string;
  destino: string;
  categoria: string;
  alimento_id: string;
  alimento: string;
  /** Unidad en la que se escribe (pacas, kg, litro, und). */
  unidad: string;
  /** Lo teórico del turno ya en la unidad de planilla. */
  teoricoValor: number;
}

export interface ColumnaCuadro {
  alimento_id: string;
  alimento: string;
  unidad: string;
  /** Suma de lo teórico del turno para este alimento (todos los destinos). */
  totalTeorico: number;
}

export interface DestinoCuadro<T extends FilaCuadro> {
  key: string;
  destino: string;
  categoria: string;
  /** alimento_id → raciones de ese destino con ese alimento (casi siempre una; dieta + suplemento = dos). */
  celdas: Record<string, T[]>;
}

const orden = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });

/** Redondeo para sumar valores de planilla sin arrastrar 0,30000000000000004. */
export const redondear2 = (n: number) => Math.round(n * 100) / 100;

export function agruparPlanilla<T extends FilaCuadro>(filas: T[]): { columnas: ColumnaCuadro[]; destinos: DestinoCuadro<T>[] } {
  const cols = new Map<string, ColumnaCuadro>();
  const dest = new Map<string, DestinoCuadro<T>>();

  for (const f of filas) {
    const c = cols.get(f.alimento_id) ?? { alimento_id: f.alimento_id, alimento: f.alimento, unidad: f.unidad, totalTeorico: 0 };
    c.totalTeorico += f.teoricoValor;
    cols.set(f.alimento_id, c);

    const d = dest.get(f.destino_key) ?? { key: f.destino_key, destino: f.destino, categoria: f.categoria, celdas: {} };
    (d.celdas[f.alimento_id] ??= []).push(f);
    dest.set(f.destino_key, d);
  }

  return {
    columnas: [...cols.values()].map((c) => ({ ...c, totalTeorico: redondear2(c.totalTeorico) })).sort((a, b) => orden(a.alimento, b.alimento)),
    destinos: [...dest.values()].sort((a, b) => orden(a.destino, b.destino)),
  };
}

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Filtro del cuadro: por categoría (vacía = todas) y por texto en el nombre del destino. */
export function filtrarDestinos<T extends FilaCuadro>(
  destinos: DestinoCuadro<T>[],
  { categoria, busca }: { categoria: string; busca: string },
): DestinoCuadro<T>[] {
  const q = sinTildes(busca);
  return destinos.filter((d) => (!categoria || d.categoria === categoria) && (!q || sinTildes(d.destino).includes(q)));
}

/** Categorías presentes en el cuadro, para el filtro. */
export function categoriasDelCuadro<T extends FilaCuadro>(destinos: DestinoCuadro<T>[]): string[] {
  return [...new Set(destinos.map((d) => d.categoria))].sort(orden);
}
