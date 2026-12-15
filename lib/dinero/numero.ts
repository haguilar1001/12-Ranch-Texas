// Números con formato Colombia: punto para miles y coma para decimales (1.000 · 1.234,5).
// Aquí vive lo común para MOSTRAR cantidades (gramos, cabezas, kilos...) y para LEER lo que se
// escribe en una casilla. El dinero en pesos sigue con `formatearCOP`/`parseCOP` (lib/dinero/cop).
//
// No se usa `toLocaleString("es-CO")` para los miles: en español el ICU de algunos navegadores
// (Safari del iPhone) no agrupa los números de 4 cifras y mostraba "1000". Mismo motivo que cop.ts.

const conPuntos = (digitos: string) => digitos.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/**
 * Número → texto con miles y coma decimal: formatearNumero(1000) = "1.000";
 * formatearNumero(1234.5, { max: 2 }) = "1.234,5". `max` = decimales máximos (por defecto 0),
 * `min` = decimales mínimos (por defecto 0: no rellena con ceros).
 */
export function formatearNumero(valor: number, op: { max?: number; min?: number } = {}): string {
  if (!Number.isFinite(valor)) return "";
  const max = op.max ?? 0;
  const min = Math.min(op.min ?? 0, max);
  const redondeado = Number(Math.abs(valor).toFixed(max));
  const [entera, dec = ""] = redondeado.toFixed(max).split(".");
  const decimales = dec.replace(/0+$/, "").padEnd(min, "0");
  const negativo = valor < 0 && redondeado !== 0;
  return `${negativo ? "-" : ""}${conPuntos(entera)}${decimales ? `,${decimales}` : ""}`;
}

/**
 * "0,5", "0.5", "1.500", "1.500,5" → número. null si está vacío o no es válido.
 * Con coma: la coma es el decimal y los puntos son miles. Sin coma: un punto seguido de
 * EXACTAMENTE 3 dígitos es de miles ("1.500" = 1500, "1.500.000" = 1500000); cualquier otro
 * punto es decimal ("0.5", "1.5", "2.25"). Acepta "$" y espacios ("$ 1.234.567").
 */
export function parseNumero(texto: string | number | null | undefined): number | null {
  if (typeof texto === "number") return Number.isFinite(texto) ? texto : null;
  const limpio = (texto ?? "").trim().replace(/[\s$ ]/g, "");
  if (!limpio) return null;
  let normalizado = limpio;
  if (limpio.includes(",")) normalizado = limpio.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(limpio)) normalizado = limpio.replace(/\./g, "");
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : null;
}

/**
 * Da formato de miles al texto de una casilla MIENTRAS se escribe. Todo punto del texto es de
 * miles (los que ya puso el formato); la coma es el decimal. `decimales` = máximo permitido
 * (0 = solo enteros). Conserva una coma final ("1,") para poder seguir escribiendo.
 */
export function formatearEntrada(texto: string, decimales = 0): string {
  const t = texto.replace(/[^\d.,]/g, "");
  const i = t.indexOf(",");
  const enteraCruda = (i === -1 ? t : t.slice(0, i)).replace(/\D/g, "");
  const entera = conPuntos(enteraCruda.replace(/^0+(?=\d)/, ""));
  if (decimales <= 0 || i === -1) return entera;
  const dec = t.slice(i + 1).replace(/\D/g, "").slice(0, decimales);
  return `${entera || "0"},${dec}`;
}
