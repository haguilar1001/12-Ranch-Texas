import { formatearNumero } from "@/lib/dinero/numero";
// Factura leída de un archivo (factura electrónica o foto). PURO para poder probarlo.
//
// Todos los valores en pesos enteros (COP). En cada línea:
//  · valorUnitario: precio por unidad ANTES de IVA (como viene en la factura).
//  · iva: IVA total de la línea.
//  · total: lo que cuesta la línea CON IVA (= cantidad × valorUnitario − descuento + iva).

export interface LineaLeida {
  descripcion: string;
  codigo: string | null;
  cantidad: number;
  unidad: string | null;
  valorUnitario: number;
  iva: number;
  total: number;
}

export interface FacturaLeida {
  fuente: "xml" | "ia";
  proveedor: { nombre: string; nit: string | null };
  numero: string | null;
  fecha: string | null; // YYYY-MM-DD
  vence: string | null; // YYYY-MM-DD
  lineas: LineaLeida[];
  subtotal: number; // antes de IVA
  iva: number;
  total: number; // a pagar
  cufe: string | null;
  /** Dudas que dejó la lectura (solo IA): números borrosos, sumas que no cuadran… */
  avisos: string[];
}

/** NIT sin puntos, guiones ni dígito de verificación: "901.522.325-7" → "901522325". */
export function limpiarNit(nit: string | null | undefined): string | null {
  if (!nit) return null;
  const s = String(nit).trim();
  const sinDv = /^[\d.\s]+-\s*\d$/.test(s) ? s.replace(/-\s*\d$/, "") : s;
  const d = sinDv.replace(/\D/g, "");
  return d || null;
}

/** Texto para comparar: mayúsculas, sin tildes, sin signos repetidos ni espacios dobles. */
export function normalizar(t: string): string {
  return t
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9*.,/ -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const palabras = (t: string) => normalizar(t).split(/[\s*.,/-]+/).filter((p) => p.length >= 3 && !/^\d+$/.test(p));

/**
 * Alimento que más se parece a la descripción de la factura (o null). Cuenta cuántas palabras
 * del nombre del alimento aparecen en la descripción; exige al menos la mitad.
 */
export function alimentoParecido<T extends { id: string; nombre: string }>(descripcion: string, alimentos: T[]): T | null {
  const d = new Set(palabras(descripcion));
  let mejor: { a: T; puntaje: number } | null = null;
  for (const a of alimentos) {
    const p = palabras(a.nombre);
    if (!p.length) continue;
    const comunes = p.filter((x) => d.has(x)).length;
    const puntaje = comunes / p.length;
    if (comunes > 0 && puntaje >= 0.5 && (!mejor || puntaje > mejor.puntaje)) mejor = { a, puntaje };
  }
  return mejor?.a ?? null;
}

/** Precio con IVA por unidad de la app: el total de la línea repartido en la cantidad (ya convertida). */
export function precioConIva(totalLinea: number, cantidadApp: number): number {
  return cantidadApp > 0 ? Math.round(totalLinea / cantidadApp) : 0;
}

/** ¿La suma de las líneas y el total de la factura cuadran? (tolerancia de redondeo: $ 1 por línea). */
export function revisarSumas(f: Pick<FacturaLeida, "lineas" | "subtotal" | "iva" | "total">): string[] {
  const avisos: string[] = [];
  const suma = f.lineas.reduce((t, l) => t + l.total, 0);
  const tol = Math.max(2, f.lineas.length);
  if (f.total && Math.abs(suma - f.total) > tol) avisos.push(`Las líneas suman ${formatearNumero(suma, { max: 3 })} pero el total de la factura es ${formatearNumero(f.total, { max: 3 })}.`);
  if (f.total && f.subtotal && Math.abs(f.subtotal + f.iva - f.total) > tol) avisos.push("Subtotal + IVA no da el total: revisa si hay descuentos u otros cargos.");
  return avisos;
}
