// Bonos empresariales. PURO (sin base de datos) para poder probarlo.
//
//  · Una EMPRESA (ClienteCredito) recibe bonos en LOTES. El número de lote va impreso en el bono
//    y es único por AÑO (el número se repite entre años, nunca dentro del mismo año).
//  · Un lote puede recibir varias ENTREGAS en el año (p. ej. el lote 3 en abril y en julio), y cada
//    entrega trae una o varias LÍNEAS de paquete (OPCION 1 ADULTO, OPCION 4 NIÑOS…) con el valor
//    unitario de parque y restaurante del día de la entrega (foto: el catálogo puede cambiar).
//  · Saldo de una línea = entregado − redimido (redenciones no anuladas) − vencido (cierre de año).
//  · Vigencia por defecto: 31 de diciembre del año de la entrega (editable con motivo).
//  · Lo que vence sin redimirse es ingreso del parque: el cierre lo deja registrado por línea.
//
// Fechas como texto "YYYY-MM-DD" (día de Bogotá); dinero en pesos enteros.

import { fechaBogota } from "../tiempo";

export type Res<T> = { ok: true; datos: T } | { ok: false; error: string };
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const esFecha = (s: string | null | undefined): s is string => !!s && FECHA.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** Días antes del vencimiento en que una línea pasa a "por vencer". */
export const DIAS_AVISO_VENCIMIENTO = 30;

export const anioDe = (fecha: string) => Number(fecha.slice(0, 4));

/**
 * Número del siguiente lote automático del año: año + consecutivo de 4 dígitos (20260001, 20260002…).
 * Solo cuentan los de ese formato: los lotes viejos escritos a mano (0 a 121 en 2026) no lo mueven.
 */
export function siguienteLote(anio: number, numeros: number[]): number {
  const base = anio * 10_000;
  return Math.max(base, ...numeros.filter((n) => n > base && n < base + 10_000)) + 1;
}

/** Vigencia por defecto: 31 de diciembre del año de la entrega. */
export const vigenciaPorDefecto = (fechaEntrega: string) => `${fechaEntrega.slice(0, 4)}-12-31`;

const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);

/** El día del vencimiento todavía se puede redimir; vence al día siguiente. */
export const estaVencida = (vence: string, hoy: string) => hoy > vence;

// ------------------------------------------------------------------ Catálogo

export interface ValorPaquete { valorParque: number; valorRestaurante: number; vigenteDesde: string; vigenteHasta: string | null }

/** Valor del paquete vigente en `fecha` (la fila con el `vigenteDesde` más reciente que la cubre). */
export function valorVigente(valores: ValorPaquete[], fecha: string): ValorPaquete | null {
  return [...valores]
    .filter((v) => v.vigenteDesde <= fecha && (!v.vigenteHasta || v.vigenteHasta >= fecha))
    .sort((a, b) => b.vigenteDesde.localeCompare(a.vigenteDesde))[0] ?? null;
}

/** Id con el que la pantalla nombra una tarifa de taquilla vendida en bonos (su paquete se crea con la primera entrega). */
const PREFIJO_TARIFA = "tarifa:";
export const idDeTarifa = (tipoId: string) => PREFIJO_TARIFA + tipoId;
export const tipoDeTarifa = (paqueteId: string) => (paqueteId.startsWith(PREFIJO_TARIFA) ? paqueteId.slice(PREFIJO_TARIFA.length) : null);

/**
 * Tarifas de taquilla (vigencia por instante) como valores de paquete (vigencia por día de Bogotá):
 * en cada día manda la tarifa que quedó rigiendo al cerrar el día. Restaurante en $0: la taquilla
 * solo cobra parque.
 */
export function valoresDeTarifas(tarifas: { valor: number; desde: Date; hasta: Date | null }[]): ValorPaquete[] {
  const ayer = (dia: string) => new Date(Date.parse(`${dia}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return [...tarifas]
    .sort((a, b) => b.desde.getTime() - a.desde.getTime())
    .map((t) => ({
      valorParque: t.valor, valorRestaurante: 0, vigenteDesde: fechaBogota(t.desde),
      // +1 s: una tarifa cerrada a las 23:59:59 sí cubrió ese día completo.
      vigenteHasta: t.hasta ? ayer(fechaBogota(new Date(t.hasta.getTime() + 1000))) : null,
    }))
    .filter((v) => !v.vigenteHasta || v.vigenteHasta >= v.vigenteDesde)
    // Dos que arrancan el mismo día: primero la que sigue abierta, como en taquilla (`valorVigente` toma la primera).
    .sort((a, b) => b.vigenteDesde.localeCompare(a.vigenteDesde) || Number(!!a.vigenteHasta) - Number(!!b.vigenteHasta));
}

// ------------------------------------------------------------------ Saldos y estados

export interface Movimiento { cantidad: number; anulada?: boolean }
export const cantidadActiva = (ms: Movimiento[]) => ms.filter((m) => !m.anulada).reduce((t, m) => t + m.cantidad, 0);

export const saldoLinea = (l: { cantidad: number; redimido: number; vencido: number }) => Math.max(0, l.cantidad - l.redimido - l.vencido);

export type EstadoBono = "vigente" | "por_vencer" | "vencido" | "agotado" | "anulado";
export const ESTADOS_BONO: { id: EstadoBono; label: string }[] = [
  { id: "vigente", label: "Vigente" },
  { id: "por_vencer", label: "Por vencer" },
  { id: "vencido", label: "Vencido" },
  { id: "agotado", label: "Redimido todo" },
  { id: "anulado", label: "Anulado" },
];

export interface LineaSaldo { cantidad: number; redimido: number; vencido: number; vence: string; anulada?: boolean }

/**
 * Estado de una línea (o de una entrega/lote sumando sus líneas con el mismo `vence`).
 * Orden: anulado > agotado (todo redimido) > vencido > por vencer > vigente.
 */
export function estadoLinea(l: LineaSaldo, hoy: string, diasAviso = DIAS_AVISO_VENCIMIENTO): EstadoBono {
  if (l.anulada) return "anulado";
  if (l.cantidad > 0 && l.redimido >= l.cantidad) return "agotado";
  if (l.vencido > 0 || estaVencida(l.vence, hoy)) return "vencido";
  if (diasEntre(hoy, l.vence) <= diasAviso) return "por_vencer";
  return "vigente";
}

export interface LineaValorada extends LineaSaldo { valorParque: number; valorRestaurante: number }

export interface Totales {
  entregado: number; redimido: number; vencido: number; saldo: number;
  /** Del saldo, lo que ya pasó su fecha y aún no se cierra (lo que el cierre convertirá en ingreso). */
  saldoVencidoSinCerrar: number;
  valorEntregado: { parque: number; restaurante: number };
  valorRedimido: { parque: number; restaurante: number };
  valorVencido: { parque: number; restaurante: number };
  valorSaldo: { parque: number; restaurante: number };
}

const vacio = (): Totales => ({
  entregado: 0, redimido: 0, vencido: 0, saldo: 0, saldoVencidoSinCerrar: 0,
  valorEntregado: { parque: 0, restaurante: 0 }, valorRedimido: { parque: 0, restaurante: 0 },
  valorVencido: { parque: 0, restaurante: 0 }, valorSaldo: { parque: 0, restaurante: 0 },
});

/** Suma cantidades y valores (unitario × cantidad) de varias líneas. Las anuladas no cuentan. */
export function totalizar(lineas: LineaValorada[], hoy: string): Totales {
  const t = vacio();
  for (const l of lineas) {
    if (l.anulada) continue;
    const s = saldoLinea(l);
    t.entregado += l.cantidad; t.redimido += l.redimido; t.vencido += l.vencido; t.saldo += s;
    if (estaVencida(l.vence, hoy)) t.saldoVencidoSinCerrar += s;
    t.valorEntregado.parque += l.cantidad * l.valorParque; t.valorEntregado.restaurante += l.cantidad * l.valorRestaurante;
    t.valorRedimido.parque += l.redimido * l.valorParque; t.valorRedimido.restaurante += l.redimido * l.valorRestaurante;
    t.valorVencido.parque += l.vencido * l.valorParque; t.valorVencido.restaurante += l.vencido * l.valorRestaurante;
    t.valorSaldo.parque += s * l.valorParque; t.valorSaldo.restaurante += s * l.valorRestaurante;
  }
  return t;
}

/** Totales del encabezado de la entrega (se guardan, pero siempre se pueden recalcular del detalle). */
export function totalesEntrega(lineas: { cantidad: number; valorParque: number; valorRestaurante: number }[]) {
  const cantidad = lineas.reduce((t, l) => t + l.cantidad, 0);
  const parque = lineas.reduce((t, l) => t + l.cantidad * l.valorParque, 0);
  const restaurante = lineas.reduce((t, l) => t + l.cantidad * l.valorRestaurante, 0);
  return { cantidad, parque, restaurante, total: parque + restaurante };
}

// ------------------------------------------------------------------ Límites (columnas INTEGER de PostgreSQL)

/** Mayor entero que cabe en una columna INTEGER (Int de Prisma). */
export const MAX_INT = 2_147_483_647;
/** Tope de bonos por línea de entrega (el lote más grande de 2026 fue de ~1.400). */
export const MAX_CANTIDAD_LINEA = 20_000;
/** Tope del valor unitario de un paquete (parque o restaurante). */
export const MAX_VALOR_UNITARIO = 10_000_000;

/** Con los valores ya puestos, que ningún total (línea, parque, restaurante, total) se desborde. */
export function validarTotalesEntrega(lineas: { cantidad: number; valorParque: number; valorRestaurante: number }[]): Res<null> {
  for (const l of lineas) {
    if (l.cantidad * (l.valorParque + l.valorRestaurante) > MAX_INT) return { ok: false, error: "El valor de una línea es demasiado grande. Divide la entrega en varias." };
  }
  const t = totalesEntrega(lineas);
  if (t.cantidad > MAX_INT || t.total > MAX_INT) return { ok: false, error: "El total de la entrega es demasiado grande (máximo $ 2.147.483.647). Divide la entrega en varias." };
  return { ok: true, datos: null };
}

// ------------------------------------------------------------------ Cierre de vencidos

/**
 * ¿Se puede cerrar la entrega hoy? Activa, sin cierre y con la vigencia ya pasada. Es el mismo
 * criterio que usa el `updateMany` que la reclama en la base (si la prorrogan, ya no se cierra).
 */
export const entregaCerrable = (e: { anulada: boolean; cerrada: boolean; vence: string }, hoy: string) => !e.anulada && !e.cerrada && estaVencida(e.vence, hoy);

/**
 * Ingreso por bonos vencidos: SOLO la parte de parque. La empresa le paga al parque solo el parque;
 * el restaurante cobra aparte, así que su valor se informa pero no es ingreso del parque.
 * Las entregas anuladas no cuentan.
 */
export function ingresoVencidos(vs: { cantidad: number; valorParque: number; valorRestaurante: number; anulada?: boolean }[]) {
  const ok = vs.filter((v) => !v.anulada);
  return {
    cantidad: ok.reduce((t, v) => t + v.cantidad, 0),
    ingresoParque: ok.reduce((t, v) => t + v.valorParque, 0),
    /** Informativo: NO es ingreso del parque. */
    restauranteInformativo: ok.reduce((t, v) => t + v.valorRestaurante, 0),
  };
}

export interface LineaCierre { id: string; cantidad: number; redimido: number; yaCerrada: boolean; valorParque: number; valorRestaurante: number }

/**
 * Qué se registra como vencido al cerrar una entrega cuya vigencia ya pasó. Idempotente: las líneas
 * ya cerradas no vuelven a salir, y las que no tienen saldo tampoco (no hay ingreso que registrar).
 */
export function vencimientosPorRegistrar(e: { vence: string; anulada: boolean; lineas: LineaCierre[] }, hoy: string) {
  if (!entregaCerrable({ anulada: e.anulada, cerrada: false, vence: e.vence }, hoy)) return [];
  return e.lineas
    .filter((l) => !l.yaCerrada)
    .map((l) => {
      const cantidad = saldoLinea({ cantidad: l.cantidad, redimido: l.redimido, vencido: 0 });
      return { detalleId: l.id, cantidad, valorParque: cantidad * l.valorParque, valorRestaurante: cantidad * l.valorRestaurante };
    })
    .filter((v) => v.cantidad > 0);
}

// ------------------------------------------------------------------ Redención (parte 2: taquilla)

export interface LineaRedimible { id: string; fechaEntrega: string; vence: string; saldo: number; anulada?: boolean }

/**
 * Reparte una redención entre las líneas del mismo lote y paquete: primero la entrega más vieja.
 * Solo usa líneas vigentes (no vencidas, no anuladas) con saldo. `faltante` > 0 = no alcanza.
 */
export function repartirRedencion(cantidad: number, lineas: LineaRedimible[], hoy: string): { aplicaciones: { detalleId: string; cantidad: number }[]; faltante: number } {
  let resto = cantidad;
  const aplicaciones: { detalleId: string; cantidad: number }[] = [];
  const usables = lineas
    .filter((l) => !l.anulada && l.saldo > 0 && !estaVencida(l.vence, hoy))
    .sort((a, b) => a.fechaEntrega.localeCompare(b.fechaEntrega) || a.vence.localeCompare(b.vence));
  for (const l of usables) {
    if (resto <= 0) break;
    const c = Math.min(resto, l.saldo);
    aplicaciones.push({ detalleId: l.id, cantidad: c });
    resto -= c;
  }
  return { aplicaciones, faltante: resto };
}

/** Valida una redención antes de repartirla. `lineas` = las del lote y paquete pedidos. */
export function validarRedencion(cantidad: number, lineas: LineaRedimible[], hoy: string): Res<{ detalleId: string; cantidad: number }[]> {
  if (!Number.isInteger(cantidad) || cantidad <= 0) return { ok: false, error: "La cantidad debe ser un número entero mayor que cero." };
  const activas = lineas.filter((l) => !l.anulada);
  if (activas.length === 0) return { ok: false, error: "Ese lote no tiene bonos de ese paquete." };
  const vigentes = activas.filter((l) => !estaVencida(l.vence, hoy));
  if (vigentes.length === 0) return { ok: false, error: `El lote está vencido (venció el ${activas.map((l) => l.vence).sort().at(-1)}).` };
  const r = repartirRedencion(cantidad, vigentes, hoy);
  if (r.faltante > 0) {
    const disponible = cantidad - r.faltante;
    return { ok: false, error: `Solo quedan ${disponible} bono(s) por redimir de ese paquete en el lote.` };
  }
  return { ok: true, datos: r.aplicaciones };
}

/**
 * Bonos que hay que pasar a vencido en una línea cuya entrega YA SE CERRÓ: lo que quedó con saldo por
 * una redención anulada después del cierre. Entregas abiertas (aunque vencidas) o anuladas: 0.
 */
export function cantidadARevencer(l: { cerrada: boolean; anulada: boolean; cantidad: number; redimido: number; vencido: number }): number {
  if (!l.cerrada || l.anulada) return 0;
  return saldoLinea(l);
}

/**
 * Corrección: de las redenciones anuladas de la venta original (`pool`), cuáles vuelve a tomar la venta
 * nueva para este lote y paquete, hasta `cantidad`, primero la entrega más vieja.
 */
export function repartirRetoma(
  b: { clienteId: string; anio: number; lote: number; paqueteId: string; cantidad: number },
  pool: { clienteId: string; anio: number; lote: number; paqueteId: string; cantidad: number; fechaEntrega: string }[],
): { indice: number; cantidad: number }[] {
  let resto = b.cantidad;
  const out: { indice: number; cantidad: number }[] = [];
  const idx = pool.map((o, i) => ({ o, i }))
    .filter(({ o }) => o.cantidad > 0 && o.clienteId === b.clienteId && o.anio === b.anio && o.lote === b.lote && o.paqueteId === b.paqueteId)
    .sort((x, y) => x.o.fechaEntrega.localeCompare(y.o.fechaEntrega) || x.i - y.i);
  for (const { o, i } of idx) {
    if (resto <= 0) break;
    const c = Math.min(resto, o.cantidad);
    out.push({ indice: i, cantidad: c });
    resto -= c;
  }
  return out;
}

// ------------------------------------------------------------------ Validaciones de captura

/** Descuento de una línea, solo sobre la parte de parque: % del valor de lista o pesos por bono. */
export interface Descuento { tipo: "porcentaje" | "pesos"; valor: number }

/**
 * Valor de parque por bono ya con descuento. El % se redondea al peso POR BONO, para que
 * cantidad × unitario dé exacto el total cobrado y lo que se redime.
 */
export function aplicarDescuento(valorLista: number, d: Descuento | null | undefined): Res<{ valorParque: number; descuento: number; porcentaje: number | null }> {
  if (!d || d.valor === 0) return { ok: true, datos: { valorParque: valorLista, descuento: 0, porcentaje: null } };
  if ((d.tipo !== "porcentaje" && d.tipo !== "pesos") || !Number.isFinite(d.valor) || d.valor < 0) return { ok: false, error: "Descuento inválido." };
  if (valorLista === 0) return { ok: false, error: "Ese paquete no tiene valor de parque para descontar." };
  if (d.tipo === "porcentaje") {
    if (d.valor > 100) return { ok: false, error: "El descuento no puede pasar de 100 %." };
    const porcentaje = Math.round(d.valor * 100) / 100;
    const descuento = Math.round((valorLista * porcentaje) / 100);
    return { ok: true, datos: { valorParque: valorLista - descuento, descuento, porcentaje } };
  }
  if (!Number.isInteger(d.valor)) return { ok: false, error: "El descuento en pesos va sin decimales." };
  if (d.valor > valorLista) return { ok: false, error: "El descuento no puede ser mayor que el valor de parque del bono." };
  return { ok: true, datos: { valorParque: valorLista - d.valor, descuento: d.valor, porcentaje: null } };
}

export interface LineaEntregaEntrada { paqueteId: string; cantidad: number; descripcion?: string | null; descuento?: Descuento | null }
export interface EntregaEntrada {
  clienteId: string;
  /** null = lote nuevo con número automático. */
  lote: number | null;
  fechaEntrega: string;
  /** null = vigencia por defecto (31-dic del año de la entrega). */
  vence: string | null; motivoVence: string | null;
  lineas: LineaEntregaEntrada[];
}

export function validarEntrega(e: EntregaEntrada, hoy: string): Res<{ anio: number; vence: string; motivoVence: string | null }> {
  if (!e.clienteId) return { ok: false, error: "Escoge la empresa." };
  if (e.lote !== null && (!Number.isInteger(e.lote) || e.lote < 0)) return { ok: false, error: "El número de lote debe ser un entero (0 o más)." };
  if (!esFecha(e.fechaEntrega) || e.fechaEntrega > hoy) return { ok: false, error: "Fecha de entrega inválida (no puede ser futura)." };
  const porDefecto = vigenciaPorDefecto(e.fechaEntrega);
  const vence = e.vence ?? porDefecto;
  if (!esFecha(vence)) return { ok: false, error: "Fecha de vencimiento inválida." };
  if (vence < e.fechaEntrega) return { ok: false, error: "El vencimiento no puede ser antes de la entrega." };
  const motivo = (e.motivoVence ?? "").trim();
  if (vence !== porDefecto && motivo.length < 5) return { ok: false, error: `El vencimiento por defecto es ${porDefecto}; para cambiarlo escribe el motivo.` };
  if (!Array.isArray(e.lineas) || e.lineas.length === 0) return { ok: false, error: "Agrega al menos un paquete." };
  for (const l of e.lineas) {
    if (!l.paqueteId) return { ok: false, error: "Escoge el paquete de cada línea." };
    if (!Number.isInteger(l.cantidad) || l.cantidad <= 0) return { ok: false, error: "Cada cantidad debe ser un entero mayor que cero." };
    if (l.cantidad > MAX_CANTIDAD_LINEA) return { ok: false, error: `Máximo ${MAX_CANTIDAD_LINEA.toLocaleString("es-CO")} bonos por línea. Si son más, divídelos en varias líneas o entregas.` };
  }
  return { ok: true, datos: { anio: anioDe(e.fechaEntrega), vence, motivoVence: vence !== porDefecto ? motivo : null } };
}

/** Anular una entrega: con motivo, y solo si no tiene redenciones activas ni está cerrada por vencimiento. */
export function validarAnulacionEntrega(e: { anulada: boolean; redencionesActivas: number; cerrada: boolean }, motivo: string): Res<null> {
  if (e.anulada) return { ok: false, error: "La entrega ya está anulada." };
  if ((motivo ?? "").trim().length < 5) return { ok: false, error: "Escribe el motivo de la anulación." };
  if (e.redencionesActivas > 0) return { ok: false, error: "No se puede anular: ya tiene bonos redimidos." };
  if (e.cerrada) return { ok: false, error: "No se puede anular: ya se cerró por vencimiento." };
  return { ok: true, datos: null };
}

/** Cambiar el vencimiento de una entrega (prórroga o corrección): con motivo y antes del cierre. */
export function validarCambioVencimiento(e: { anulada: boolean; cerrada: boolean; fechaEntrega: string; vence: string }, nueva: string, motivo: string): Res<null> {
  if (e.anulada) return { ok: false, error: "La entrega está anulada." };
  if (e.cerrada) return { ok: false, error: "La entrega ya se cerró por vencimiento: lo vencido ya se registró como ingreso." };
  if (!esFecha(nueva) || nueva < e.fechaEntrega) return { ok: false, error: "Fecha inválida (no puede ser antes de la entrega)." };
  if (nueva === e.vence) return { ok: false, error: "Es la misma fecha de vencimiento." };
  if ((motivo ?? "").trim().length < 5) return { ok: false, error: "Escribe el motivo del cambio." };
  return { ok: true, datos: null };
}

export function validarValorPaquete(v: { valorParque: number; valorRestaurante: number; vigenteDesde: string; motivo: string }): Res<null> {
  if (!Number.isInteger(v.valorParque) || v.valorParque < 0) return { ok: false, error: "El valor de parque debe ser un entero de 0 o más." };
  if (!Number.isInteger(v.valorRestaurante) || v.valorRestaurante < 0) return { ok: false, error: "El valor de restaurante debe ser un entero de 0 o más." };
  if (v.valorParque > MAX_VALOR_UNITARIO || v.valorRestaurante > MAX_VALOR_UNITARIO) return { ok: false, error: `El valor por bono no puede pasar de ${MAX_VALOR_UNITARIO.toLocaleString("es-CO")}.` };
  if (!esFecha(v.vigenteDesde)) return { ok: false, error: "Fecha de vigencia inválida." };
  if ((v.motivo ?? "").trim().length < 3) return { ok: false, error: "Escribe el motivo del cambio de valor." };
  return { ok: true, datos: null };
}

// ------------------------------------------------------------------ Empresas

const claveNombre = (n: string) => n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();

/** La empresa ya registrada con el mismo nombre, sin contar tildes, mayúsculas, puntos ni espacios de más. */
export function empresaConMismoNombre<T extends { nombre: string }>(nombre: string, existentes: T[]): T | null {
  const k = claveNombre(nombre ?? "");
  return k ? existentes.find((x) => claveNombre(x.nombre) === k) ?? null : null;
}
