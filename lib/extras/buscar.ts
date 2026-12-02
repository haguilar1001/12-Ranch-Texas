// Búsqueda de una persona por lo que escribe el operador: tolera tildes, espacios, la cédula
// y errores pequeños ("ISABEL" por "ISABELA"), para sugerir en vez de rechazar.

export interface Buscable { id: string; nombre: string; documento: string | null }

export const normalizarNombre = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9Ñ]+/g, " ").trim();

const etiqueta = (p: Buscable) => `${p.nombre}${p.documento ? ` · ${p.documento}` : ""}`;

/** La persona que corresponde exactamente a lo escrito (nombre, etiqueta de la lista o cédula). */
export function personaExacta<T extends Buscable>(texto: string, personas: T[]): T | undefined {
  const t = texto.trim();
  if (!t) return undefined;
  const n = normalizarNombre(t);
  const ced = /^[\d.\s]+$/.test(t) ? t.replace(/\D/g, "") : "";
  return personas.find((p) => etiqueta(p) === t || normalizarNombre(p.nombre) === n)
    ?? (ced.length >= 5 ? personas.find((p) => p.documento === ced) : undefined);
}

function distancia(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length];
}

function parecidoPalabra(w: string, palabras: string[]): number {
  let mejor = 0;
  for (const p of palabras) {
    if (p === w) return 1;
    if (Math.min(p.length, w.length) >= 3 && (p.startsWith(w) || w.startsWith(p))) mejor = Math.max(mejor, 0.85);
    else if (Math.min(p.length, w.length) >= 4 && distancia(p, w) <= (w.length >= 7 ? 2 : 1)) mejor = Math.max(mejor, 0.75);
  }
  return mejor;
}

/** Personas parecidas a lo escrito, de la más a la menos parecida. */
export function personasParecidas<T extends Buscable>(texto: string, personas: T[], max = 4): T[] {
  const palabras = normalizarNombre(texto).split(" ").filter((w) => w.length >= 2);
  if (!palabras.length) return [];
  return personas
    .map((p) => {
      const suyas = normalizarNombre(p.nombre).split(" ");
      const puntaje = palabras.reduce((s, w) => s + parecidoPalabra(w, suyas), 0) / palabras.length;
      return { p, puntaje };
    })
    .filter((x) => x.puntaje >= 0.7)
    .sort((a, b) => b.puntaje - a.puntaje || a.p.nombre.localeCompare(b.p.nombre))
    .slice(0, max)
    .map((x) => x.p);
}
