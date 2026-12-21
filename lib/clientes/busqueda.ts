// Búsqueda de compradores conocidos por NOMBRE en taquilla: partes puras (sin base de datos).

/** Desde cuántas letras se busca, y cuánto se recibe como máximo. */
export const MIN_LETRAS_NOMBRE = 3;
export const MAX_LETRAS_NOMBRE = 60;

/** Letras acentuadas que se igualan a la simple, en SQL (translate) igual que en `normalizarBusqueda`. */
export const CON_TILDE = "ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑáàäâéèëêíìïîóòöôúùüûñ";
export const SIN_TILDE = "AAAAEEEEIIIIOOOOUUUUNAAAAEEEEIIIIOOOOUUUUN";

/** "Héctor Núñez" → "HECTOR NUNEZ": sin tildes (tampoco la de la Ñ) y en mayúsculas. */
export function normalizarBusqueda(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
}

/**
 * Palabras que debe contener el nombre, en cualquier orden. Vacío = no se busca
 * (todavía no hay suficientes letras).
 */
export function palabrasBusqueda(consulta: string): string[] {
  const limpio = consulta.trim().slice(0, MAX_LETRAS_NOMBRE);
  if (limpio.length < MIN_LETRAS_NOMBRE) return [];
  return [...new Set(normalizarBusqueda(limpio).split(/\s+/).filter(Boolean))];
}

/** "3001234567" → "300 ••• 4567": alcanza para reconocerlo sin mostrarlo entero. */
export function enmascararCelular(celular: string): string {
  if (celular.length < 8) return `••• ${celular.slice(-4)}`;
  return `${celular.slice(0, 3)} ••• ${celular.slice(-4)}`;
}

/** "1045678901" → "••• 8901". Uno de 4 o menos no se muestra: sería mostrarlo entero. */
export function enmascararDocumento(documento: string): string {
  return documento.length > 4 ? `••• ${documento.slice(-4)}` : "•••";
}

/** Datos que la ficha de un cliente le puede poner al formulario del comprador. */
export interface FichaCliente {
  celular: string;
  documento: string | null;
  email: string | null;
  razon_social: string | null;
  nit: string | null;
}

/**
 * Qué queda en un campo al elegir un cliente. Si la ficha trae el dato, manda la ficha.
 * Si no lo trae, se conserva lo digitado, salvo que sea lo que puso OTRA ficha elegida
 * antes: ese dato es de otra persona y no puede quedar pegado a esta.
 */
export function campoAlElegir(actual: string, nuevo: string | null, heredado: string | null | undefined): string {
  if (nuevo) return nuevo;
  return heredado && actual === heredado ? "" : actual;
}
