// Flujo de caja: lo que ENTRA y SALE de verdad (base caja), por semanas del mes, y la proyección
// de las próximas semanas con lo que nos deben y lo que debemos. PURO para poder probarlo.
//
//  · Entradas: ventas de taquilla por medio de pago (sin las de CRÉDITO: esas entran cuando el
//    cliente abona), ventas fuera de taquilla que no van por cartera y abonos de clientes.
//  · Salidas: lo pagado de facturas y gastos (en la fecha del pago), por grupo de rubro, y los
//    gastos y devoluciones de la caja de taquilla.
//  · Los recaudos y traslados entre cajas no son flujo: no se cuentan.

export interface Semana { desde: string; hasta: string; label: string }

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const corta = (f: string) => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1]}`;
const sumarDias = (f: string, n: number) => { const d = new Date(`${f}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diaSemana = (f: string) => { const d = new Date(`${f}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };

/** Semanas (lunes a domingo) recortadas al mes YYYY-MM. */
export function semanasDelMes(mes: string): Semana[] {
  const [a, m] = mes.split("-").map(Number);
  const primero = `${mes}-01`;
  const ultimo = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  const out: Semana[] = [];
  let desde = primero;
  while (desde <= ultimo) {
    const fin = sumarDias(desde, 7 - diaSemana(desde));
    const hasta = fin > ultimo ? ultimo : fin;
    out.push({ desde, hasta, label: desde === hasta ? corta(desde) : `${corta(desde)}–${Number(hasta.slice(8, 10))}` });
    desde = sumarDias(hasta, 1);
  }
  return out;
}

/** Próximas `n` semanas desde hoy (la primera va de hoy al domingo). La columna 0 es "vencido". */
export function semanasProyeccion(hoy: string, n: number): Semana[] {
  const out: Semana[] = [];
  let desde = hoy;
  for (let i = 0; i < n; i++) {
    const hasta = sumarDias(desde, 7 - diaSemana(desde));
    out.push({ desde, hasta, label: i === 0 ? "Esta semana" : `${corta(desde)}–${corta(hasta)}` });
    desde = sumarDias(hasta, 1);
  }
  return out;
}

export interface Item { fecha: string; concepto: string; valor: number }
export interface FilaFlujo { concepto: string; valores: number[]; total: number }

/** Agrupa movimientos por concepto y por semana. Lo que cae fuera de las semanas se ignora. */
export function agrupar(items: Item[], semanas: Semana[]): FilaFlujo[] {
  const m = new Map<string, number[]>();
  for (const it of items) {
    const i = semanas.findIndex((s) => it.fecha >= s.desde && it.fecha <= s.hasta);
    if (i < 0 || !it.valor) continue;
    const v = m.get(it.concepto) ?? new Array(semanas.length).fill(0);
    v[i] += it.valor;
    m.set(it.concepto, v);
  }
  return [...m].map(([concepto, valores]) => ({ concepto, valores, total: valores.reduce((t, x) => t + x, 0) })).sort((a, b) => b.total - a.total);
}

export const totalPorSemana = (filas: FilaFlujo[], n: number) => Array.from({ length: n }, (_, i) => filas.reduce((t, f) => t + f.valores[i], 0));

/**
 * Proyección: lo que nos deben y lo que debemos, por semana según su fecha (vencimiento o
 * programación). Lo que ya está vencido va en la primera semana (hay que gestionarlo ya).
 */
export function proyectar(items: (Item & { vencido?: boolean })[], semanas: Semana[]): FilaFlujo[] {
  const ajustados = items.map((it) => (it.fecha < semanas[0].desde ? { ...it, fecha: semanas[0].desde, concepto: `${it.concepto} (vencido)` } : it));
  return agrupar(ajustados, semanas);
}

/** Saldo acumulado: arranca en `inicial` y suma el neto de cada semana. */
export function acumulado(inicial: number, netos: number[]): number[] {
  let s = inicial;
  return netos.map((n) => (s += n));
}
