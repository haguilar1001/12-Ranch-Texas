// Gasto rápido de contado: varios gastos pequeños pagados en efectivo (gasolina, refrigerios,
// aseo, jornales…) digitados como una planilla. Cada fila queda como un gasto pagado con su
// rubro, y si hay cuenta de tesorería, con su egreso en esa cuenta. PURO para poder probarlo.

export interface FilaRapida { fecha: string; tercero: string; rubroId: string; descripcion: string; valor: number; areaId?: string | null }

export const MARCA_RAPIDO = "GASTO-RAPIDO";
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Una fila vacía (sin nada escrito) se ignora; una a medias es un error. */
export const filaVacia = (f: Partial<FilaRapida>) => !f.tercero?.trim() && !f.descripcion?.trim() && !f.valor && !f.rubroId;

export function validarFilas(
  filas: Partial<FilaRapida>[], hoy: string, rubrosValidos: Set<string>, fechaMinima: string | null,
): { ok: true; filas: FilaRapida[]; total: number } | { ok: false; errores: { fila: number; error: string }[] } {
  const errores: { fila: number; error: string }[] = [];
  const buenas: FilaRapida[] = [];
  filas.forEach((f, i) => {
    if (filaVacia(f)) return;
    const n = i + 1;
    const err = (e: string) => errores.push({ fila: n, error: e });
    if (!FECHA.test(f.fecha ?? "") || f.fecha! > hoy) return err("fecha inválida o futura");
    if (fechaMinima && f.fecha! < fechaMinima) return err(`la cuenta lleva saldo desde el ${fechaMinima}`);
    if (!f.rubroId || !rubrosValidos.has(f.rubroId)) return err("escoge el rubro de la lista");
    const descripcion = (f.descripcion ?? "").trim();
    if (descripcion.length < 3) return err("escribe qué se compró o pagó");
    if (!Number.isInteger(f.valor) || (f.valor ?? 0) <= 0) return err("el valor debe ser mayor que cero");
    if ((f.valor ?? 0) > 50_000_000) return err("valor muy alto para un gasto rápido: regístralo como factura");
    buenas.push({ fecha: f.fecha!, tercero: (f.tercero ?? "").trim().toUpperCase(), rubroId: f.rubroId, descripcion: descripcion.toUpperCase(), valor: f.valor!, areaId: f.areaId || null });
  });
  if (errores.length) return { ok: false, errores };
  if (!buenas.length) return { ok: false, errores: [{ fila: 0, error: "no hay filas para guardar" }] };
  return { ok: true, filas: buenas, total: buenas.reduce((t, f) => t + f.valor, 0) };
}

/** Rubro más usado por cada tercero (por nombre normalizado), para sugerirlo al digitar. */
export function rubroSugerido(historial: { tercero: string; rubroId: string; n: number }[]): Record<string, string> {
  const mejor = new Map<string, { rubroId: string; n: number }>();
  for (const h of historial) {
    const k = h.tercero.trim().toUpperCase();
    const a = mejor.get(k);
    if (!a || h.n > a.n) mejor.set(k, { rubroId: h.rubroId, n: h.n });
  }
  return Object.fromEntries([...mejor].map(([k, v]) => [k, v.rubroId]));
}
