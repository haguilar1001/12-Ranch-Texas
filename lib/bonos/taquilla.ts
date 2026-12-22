// Bonos empresariales en TAQUILLA (parte 2). PURO (sin base de datos) para poder probarlo y usarlo
// también en la pantalla del cajero.
//
//  · Cada bono redimido = una persona que entra = una manilla.
//  · La línea de la venta vale lo que valía la parte de PARQUE del bono el día de la entrega
//    (`EntregaBonoDetalle.valor_parque`, foto): suma a la venta del día pero se paga con el medio
//    PREPAGADO, porque esa plata ya la pagó la empresa. El restaurante no entra a la venta.
//  · Los tipos viejos de bono (Bono Comfamiliar, Bono Coomeva, Redención Bono) funcionan hasta el
//    31-dic-2026 para los bonos 2026 del Excel; desde el 1-ene-2027 (Bogotá) la taquilla no los
//    ofrece y el servidor los rechaza. Lo decide la fecha, no alguien que se acuerde de apagarlos.

import { repartirRedencion, type LineaRedimible } from "./bonos";

/** Código del tipo de visitante de las líneas de redención (lo crea la migración de la parte 2). */
export const CODIGO_TIPO_BONO = "bono_empresarial";

/** Último día (Bogotá, inclusive) en que se aceptan los tipos viejos de bono. */
export const FIN_BONOS_VIEJOS = "2026-12-31";

/**
 * Códigos de los tipos viejos que reemplaza la redención por lote. `coomeva_qr` es el código que
 * tiene "Redención Bono" en producción (ver migración 20260913193000_escaneo_redencion_bono).
 * "Página Web" NO es un bono: sigue igual.
 */
export const CODIGOS_BONOS_VIEJOS = ["bono_comfamiliar", "bono_coomeva", "redencion_bono", "coomeva_qr"] as const;

export const esBonoViejo = (codigo: string | null | undefined) =>
  !!codigo && (CODIGOS_BONOS_VIEJOS as readonly string[]).includes(codigo);

/**
 * ¿El tipo viejo ya no se acepta en `hoy` (YYYY-MM-DD Bogotá)? Se retira después del corte o en
 * cuanto se desactiva (la carga del saldo 2026 los desactiva para redimir solo por lote).
 */
export const bonoViejoRetirado = (codigo: string | null | undefined, hoy: string, activo = true) =>
  esBonoViejo(codigo) && (hoy > FIN_BONOS_VIEJOS || !activo);

/**
 * ¿Sale el tipo como botón en la taquilla hoy? No salen el tipo de redención (entra solo por
 * "Redimir bono") ni los tipos viejos de bono después del corte.
 */
export const tipoEnBotonera = (codigo: string, hoy: string) => codigo !== CODIGO_TIPO_BONO && !bonoViejoRetirado(codigo, hoy);

// ------------------------------------------------------------------ Lo que manda la taquilla

/** Un bono a redimir en el tiquete: empresa + lote/año + paquete + cuántos. */
export interface EntradaBono {
  clienteId: string;
  anio: number;
  lote: number;
  paqueteId: string;
  cantidad: number;
}

/** Tope de bonos por línea del tiquete (cada uno es una manilla). */
export const MAX_BONOS_POR_LINEA = 500;

export const claveBono = (b: Pick<EntradaBono, "clienteId" | "anio" | "lote" | "paqueteId">) => `${b.clienteId}|${b.anio}|${b.lote}|${b.paqueteId}`;

/**
 * Valida y junta lo que pidió la taquilla. Dos filas del mismo lote y paquete se suman en una (así
 * nunca se reparte dos veces el mismo saldo). Sale ordenado por año, lote y paquete: todas las
 * transacciones bloquean los lotes en el mismo orden y no se interbloquean.
 */
export function normalizarBonos(bonos: EntradaBono[] | null | undefined): { ok: true; bonos: EntradaBono[] } | { ok: false; error: string } {
  const m = new Map<string, EntradaBono>();
  for (const b of bonos ?? []) {
    if (!b || typeof b.clienteId !== "string" || !b.clienteId || typeof b.paqueteId !== "string" || !b.paqueteId) {
      return { ok: false, error: "Bono incompleto: falta la empresa o el paquete." };
    }
    if (!Number.isInteger(b.anio) || b.anio < 2000 || b.anio > 2100 || !Number.isInteger(b.lote) || b.lote < 0) {
      return { ok: false, error: "Bono con lote o año inválido." };
    }
    if (!Number.isInteger(b.cantidad) || b.cantidad <= 0) return { ok: false, error: "La cantidad de bonos debe ser un entero mayor que cero." };
    const k = claveBono(b);
    const x = m.get(k);
    const cantidad = (x?.cantidad ?? 0) + b.cantidad;
    if (cantidad > MAX_BONOS_POR_LINEA) return { ok: false, error: `Máximo ${MAX_BONOS_POR_LINEA} bonos del mismo lote y paquete por tiquete.` };
    m.set(k, { clienteId: b.clienteId, anio: b.anio, lote: b.lote, paqueteId: b.paqueteId, cantidad });
  }
  const lista = [...m.values()].sort((a, b) => a.anio - b.anio || a.lote - b.lote || a.paqueteId.localeCompare(b.paqueteId) || a.clienteId.localeCompare(b.clienteId));
  return { ok: true, bonos: lista };
}

// ------------------------------------------------------------------ Precio de la línea

export interface FilaRedimida { redencionId: string; cantidad: number; valorParqueUnitario: number }

/**
 * Líneas de la venta para un bono redimido: una por cada valor de parque distinto. Si el saldo se
 * tomó de dos entregas del mismo lote con valores distintos (FIFO), salen dos líneas, y así el
 * detalle sigue cuadrando: cantidad × valor = lo redimido.
 */
export function lineasDeRedencion(filas: FilaRedimida[]): { valorParque: number; cantidad: number; redencionIds: string[] }[] {
  const m = new Map<number, { valorParque: number; cantidad: number; redencionIds: string[] }>();
  for (const f of filas) {
    const x = m.get(f.valorParqueUnitario) ?? { valorParque: f.valorParqueUnitario, cantidad: 0, redencionIds: [] };
    x.cantidad += f.cantidad;
    x.redencionIds.push(f.redencionId);
    m.set(f.valorParqueUnitario, x);
  }
  return [...m.values()];
}

/**
 * Línea redimible tal como la ve la taquilla (una por línea de entrega con saldo). `retoma` = parte del
 * saldo que es de la venta que se está corrigiendo: se vuelve a tomar primero, aunque esté vencida.
 */
export interface LineaTaquilla extends LineaRedimible { valorParque: number; retoma?: number }

/**
 * Vista previa en la pantalla: cuánto vale redimir `cantidad` bonos, con el mismo orden que el servidor
 * (primero lo que se retoma de la venta corregida, luego FIFO entre las entregas vigentes). El servidor
 * lo vuelve a calcular bajo bloqueo: si cambió, los pagos no cuadran y la venta no entra.
 */
export function previsualizarRedencion(cantidad: number, lineas: LineaTaquilla[], hoy: string) {
  const porValor = new Map<number, number>();
  const sumar = (v: number, c: number) => porValor.set(v, (porValor.get(v) ?? 0) + c);
  let resto = cantidad;
  for (const l of [...lineas].sort((a, b) => a.fechaEntrega.localeCompare(b.fechaEntrega))) {
    if (resto <= 0) break;
    const c = Math.min(resto, l.retoma ?? 0);
    if (c > 0) { sumar(l.valorParque, c); resto -= c; }
  }
  const normales = lineas.map((l) => ({ ...l, saldo: l.saldo - (l.retoma ?? 0) }));
  const r = repartirRedencion(resto, normales, hoy);
  for (const a of r.aplicaciones) sumar(lineas.find((l) => l.id === a.detalleId)?.valorParque ?? 0, a.cantidad);
  const partes = [...porValor].map(([valorParque, c]) => ({ valorParque, cantidad: c }));
  return { valor: partes.reduce((t, p) => t + p.valorParque * p.cantidad, 0), faltante: r.faltante, porValor: partes };
}

/**
 * PREPAGADO solo puede cubrir lo que ya venía pago: líneas de bono empresarial y tipos prepagados (Página
 * Web, convenios). Si cubre más, se estaría metiendo plata del día como "ya pagada" y no cuadraría el cajón.
 * `montoPrepagadoLineas` = suma de esas líneas (ver `montoPrepagado` en lib/caja/medios).
 */
export function errorPrepagado(pagos: { medio_pago_id: string; monto: number }[], idPrepagado: string | null, montoPrepagadoLineas: number): string | null {
  if (!idPrepagado) return null;
  const pre = pagos.filter((p) => p.medio_pago_id === idPrepagado).reduce((t, p) => t + p.monto, 0);
  if (pre <= montoPrepagadoLineas) return null;
  return `PREPAGADO (${pre.toLocaleString("es-CO")}) no puede ser más que lo que ya venía pago en este tiquete (bonos y prepagados: ${montoPrepagadoLineas.toLocaleString("es-CO")}). Cobra la diferencia con otro medio.`;
}

/**
 * Tipos viejos de bono que tiene una venta y que ya no se reciben `hoy`. Corregirla los dejaría por fuera
 * (la taquilla ya no los ofrece), así que la corrección se bloquea: solo se puede anular.
 */
export function bonosViejosRetiradosEn(tipos: { codigo: string; nombre: string; activo?: boolean }[], hoy: string): string[] {
  return [...new Set(tipos.filter((t) => bonoViejoRetirado(t.codigo, hoy, t.activo ?? true)).map((t) => t.nombre))];
}

/** Un bono escaneado, ya puesto en el tiquete. */
export interface BonoQrTiquete { id: string; payload: string; cliente: string; anio: number; lote: number; paquete: string; codigo: string; valorParque: number }

/**
 * Tiquete con solo bonos empresariales (sin entradas ni cortesías): el comprador es la empresa y el
 * celular es opcional. Con cualquier otra línea, el celular vuelve a ser obligatorio.
 */
export function esSoloBonos(e: { lineas: unknown[]; bonos?: unknown[]; bonos_qr?: unknown[] }): boolean {
  return e.lineas.length === 0 && (e.bonos?.length ?? 0) + (e.bonos_qr?.length ?? 0) > 0;
}

/** Código visible de un bono con QR: lote + consecutivo ("20260001-0007"). */
export const codigoBono = (lote: number, consecutivo: number) => `${lote}-${String(consecutivo).padStart(4, "0")}`;

/** Tope de QR por tiquete (cada uno es una manilla). */
export const MAX_QR_POR_TIQUETE = 500;

/** Texto del bono en el tiquete: "Bono · EMPRESA · Lote 12/2027 · OPCION 1 ADULTO × 3". */
export const etiquetaBono = (b: { cliente: string; lote: number; anio: number; paquete: string; cantidad: number }) =>
  `Bono · ${b.cliente} · Lote ${b.lote}/${b.anio} · ${b.paquete} × ${b.cantidad}`;
