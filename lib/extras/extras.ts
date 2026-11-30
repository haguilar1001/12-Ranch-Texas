// Extras: personal que se paga por jornada. PURO (sin base de datos) para poder probarlo.
//
//  · Cada jornada vale la tarifa de su cargo ESE día: ordinaria, o la de domingo/festivo si es
//    domingo o festivo de Colombia (el sábado es ordinario, como en el Excel de turnos).
//  · Las tarifas tienen vigencia: se usa la más reciente con vigente_desde ≤ fecha.
//  · Se liquida por semana de lunes a domingo.
import { festivosColombia } from "../../scripts/festivos-co";

export type TipoDia = "ordinario" | "domingo_festivo";

const festivosCache = new Map<number, Record<string, string>>();
export function festivo(fecha: string): string | null {
  const anio = Number(fecha.slice(0, 4));
  if (!festivosCache.has(anio)) festivosCache.set(anio, festivosColombia(anio));
  return festivosCache.get(anio)![fecha] ?? null;
}

const diaSemana = (fecha: string) => { const d = new Date(`${fecha}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; }; // 1=lunes … 7=domingo

export function tipoDia(fecha: string): TipoDia {
  return diaSemana(fecha) === 7 || festivo(fecha) ? "domingo_festivo" : "ordinario";
}

export function sumarDias(fecha: string, n: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Lunes de la semana de una fecha. */
export const lunesDe = (fecha: string) => sumarDias(fecha, 1 - diaSemana(fecha));
/** Los 7 días (lunes a domingo) de la semana que empieza en `lunes`. */
export const diasSemana = (lunes: string) => Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));

export interface Tarifa { ordinario: number; domingoFestivo: number; vigenteDesde: string }

/** Tarifa vigente en una fecha (la de vigente_desde más reciente que no la pase). */
export function tarifaVigente(tarifas: Tarifa[], fecha: string): Tarifa | null {
  return tarifas.filter((t) => t.vigenteDesde <= fecha).sort((a, b) => b.vigenteDesde.localeCompare(a.vigenteDesde))[0] ?? null;
}

/** Valor de una jornada: la tarifa del cargo vigente ese día, ordinaria o de domingo/festivo. */
export function valorJornada(tarifas: Tarifa[], fecha: string): { tipo: TipoDia; valor: number } | null {
  const t = tarifaVigente(tarifas, fecha);
  if (!t) return null;
  const tipo = tipoDia(fecha);
  return { tipo, valor: tipo === "domingo_festivo" ? t.domingoFestivo : t.ordinario };
}

export interface JornadaLiq { empleadoId: string; nombre: string; fecha: string; valor: number; cargo: string; area: string | null }

export interface FilaLiquidacion {
  empleadoId: string; nombre: string; area: string | null; dias: Record<string, number>; cargos: string[]; jornadas: number; total: number;
}

/** Liquidación de una semana: por persona, el valor de cada día y el total; y totales por día y por área. */
export function liquidar(jornadas: JornadaLiq[], dias: string[]) {
  const porPersona = new Map<string, FilaLiquidacion>();
  for (const j of jornadas) {
    if (!dias.includes(j.fecha)) continue;
    const f = porPersona.get(j.empleadoId) ?? { empleadoId: j.empleadoId, nombre: j.nombre, area: j.area, dias: {}, cargos: [], jornadas: 0, total: 0 };
    f.dias[j.fecha] = (f.dias[j.fecha] ?? 0) + j.valor;
    if (!f.cargos.includes(j.cargo)) f.cargos.push(j.cargo);
    f.jornadas += 1;
    f.total += j.valor;
    porPersona.set(j.empleadoId, f);
  }
  const filas = [...porPersona.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
  const porDia = Object.fromEntries(dias.map((d) => [d, filas.reduce((t, f) => t + (f.dias[d] ?? 0), 0)]));
  const porArea = new Map<string, { personas: number; total: number }>();
  for (const f of filas) {
    const k = f.area ?? "SIN ÁREA";
    const a = porArea.get(k) ?? { personas: 0, total: 0 };
    a.personas += 1;
    a.total += f.total;
    porArea.set(k, a);
  }
  return {
    filas, porDia,
    porArea: [...porArea].map(([area, v]) => ({ area, ...v })).sort((a, b) => b.total - a.total),
    total: filas.reduce((t, f) => t + f.total, 0),
    jornadas: filas.reduce((t, f) => t + f.jornadas, 0),
  };
}

// ------------------------------------------------------------------ Archivos de pago y contables

export interface Beneficiario {
  nombre: string; documento: string | null; bancoCodigo: number | null; cuenta: string | null; tipoTransaccion: number | null;
  centroCosto: number | null; total: number;
}

/** Problemas que impiden pagarle a alguien por transferencia (sin cédula, banco o cuenta). */
export function faltantesPago(b: Beneficiario): string[] {
  const f: string[] = [];
  if (!b.documento) f.push("cédula");
  if (!b.bancoCodigo) f.push("banco");
  if (!b.cuenta) f.push("cuenta");
  return f;
}

export const BANCOS: Record<number, string> = { 1507: "NEQUI", 1007: "BANCOLOMBIA", 1551: "DAVIPLATA", 1052: "BANCO AV VILLAS", 1051: "DAVIVIENDA", 1001: "BANCO DE BOGOTÁ", 1023: "BANCO DE OCCIDENTE", 1013: "BBVA", 1002: "BANCO POPULAR", 1032: "BANCO CAJA SOCIAL" };

const soloNumero = (s: string | null) => (s ?? "").replace(/\D/g, "");

export interface ParametrosPago { nitPagador: string; tipoPago: string; cuentaDebito: string; tipoCuentaDebito: string; descripcion: string; fechaAplicacion: string }

/**
 * Filas del archivo de pagos masivos de Bancolombia (PAB), con el mismo formato de la hoja
 * FORMATOPAB del Excel: encabezado del pagador, encabezado de beneficiarios y una fila por persona.
 */
export function filasPab(p: ParametrosPago, bs: Beneficiario[]): (string | number)[][] {
  const fecha = p.fechaAplicacion.replace(/-/g, "");
  return [
    ["NIT PAGADOR", "TIPO DE PAGO", "APLICACIÓN", "SECUENCIA DE ENVÍO", "NRO CUENTA A DEBITAR", "TIPO DE CUENTA A DEBITAR", "DESCRIPCIÓN DEL PAGO"],
    [Number(soloNumero(p.nitPagador)), Number(p.tipoPago), "I", 1, Number(soloNumero(p.cuentaDebito)), p.tipoCuentaDebito, p.descripcion],
    ["Tipo Documento Beneficiario", "Nit Beneficiario", "Nombre Beneficiario ", "Tipo Transaccion ", "Código Banco ", "No Cuenta Beneficiario ", "Email ", "Documento Autorizado ", "Referencia ", "OficinaEntrega ", "ValorTransaccion ", "Fecha de aplicación"],
    ...bs.filter((b) => b.total > 0).map((b) => [
      1, Number(soloNumero(b.documento)) || "", b.nombre.slice(0, 30), b.tipoTransaccion ?? 37, b.bancoCodigo ?? "", soloNumero(b.cuenta), "", "", "", "", Math.round(b.total), fecha,
    ]),
  ];
}

export interface ParametrosPlano { empresa: string; numero: number; fecha: string; cuentaGasto: string; cuentaPasivo: string; cuentaBanco: string; numeroCausado: number; horaHHMMSS: string }

const ENC_PLANO = [
  "TIPO DE COMPROBANTE (OBLIGATORIO)", "CÓDIGO COMPROBANTE  (OBLIGATORIO)", "NÚMERO DE DOCUMENTO", "CUENTA CONTABLE   (OBLIGATORIO)", "DÉBITO O CRÉDITO (OBLIGATORIO)",
  "VALOR DE LA SECUENCIA   (OBLIGATORIO)", "AÑO DEL DOCUMENTO", "MES DEL DOCUMENTO", "DÍA DEL DOCUMENTO", "CÓDIGO DEL VENDEDOR", "CÓDIGO DE LA CIUDAD", "CÓDIGO DE LA ZONA",
  "SECUENCIA", "CENTRO DE COSTO", "SUBCENTRO DE COSTO", "NIT", "SUCURSAL", "DESCRIPCIÓN DE LA SECUENCIA", "NÚMERO DE CHEQUE", "COMPROBANTE ANULADO",
  "CÓDIGO DEL MOTIVO DE DEVOLUCIÓN", "FORMA DE PAGO", "VALOR DEL CARGO 1 DE LA SECUENCIA", "VALOR DEL CARGO 2 DE LA SECUENCIA", "VALOR DEL DESCUENTO 1 DE LA SECUENCIA",
  "VALOR DEL DESCUENTO 2 DE LA SECUENCIA", "VALOR DEL DESCUENTO 3 DE LA SECUENCIA", "FACTURA ELECTRÓNICA A DEBITAR/ACREDITAR", "NÚMERO DE FACTURA ELECTRÓNICA A DEBITAR/ACREDITAR",
  "PREFIJO DE ORDER REFERENCE", "CONSECUTIVO DE ORDER REFERENCE", "PREFIJO ORDEN DE ENTREGA", "NUMERO ORDEN DE ENTREGA", "AÑO FECHA DE ORDEN DE ENTREGA",
  "MES FECHA DE ORDEN DE ENTREGA", "DÍA FECHA DE ORDEN DE ENTREGA", "INGRESOS PARA TERCEROS",
];
export const ENCABEZADO_P3 = [...ENC_PLANO, "FECHA ACTUALIZACIÓN DEL DOCUMENTO", "HORA DE ACTUALIZACIÓN DEL DOCUMENTO", "PORCENTAJE DEL IVA DE LA SECUENCIA",
  "VALOR DE IVA DE LA SECUENCIA", "BASE DE RETENCIÓN", "BASE PARA CUENTAS MARCADAS COMO RETEIVA", "SECUENCIA GRAVADA O EXCENTA", "PORCENTAJE AIU", "BASE IVA AIU",
  "VALOR TOTAL IMPOCONSUMO DE LA SECUENCIA", "TIPO Y COMPROBANTE CRUCE", "NÚMERO DE DOCUMENTO CRUCE", "NÚMERO DE VENCIMIENTO", "AÑO VENCIMIENTO DE DOCUMENTO CRUCE",
  "MES VENCIMIENTO DE DOCUMENTO CRUCE", "DÍA VENCIMIENTO DE DOCUMENTO CRUCE"];
export const ENCABEZADO_L15 = [...ENC_PLANO, "TIPO Y COMPROBANTE CRUCE", "NÚMERO DE DOCUMENTO CRUCE", "NÚMERO DE VENCIMIENTO", "AÑO VENCIMIENTO DE DOCUMENTO CRUCE",
  "MES VENCIMIENTO DE DOCUMENTO CRUCE", "DÍA VENCIMIENTO DE DOCUMENTO CRUCE"];

const partesFecha = (f: string) => [Number(f.slice(0, 4)), Number(f.slice(5, 7)), Number(f.slice(8, 10))] as const;

/**
 * Plano contable P-3 (causado): por persona dos líneas, débito al gasto ("OBRA") y crédito a la
 * cuenta por pagar ("TURNOS EXTRAS"). Un documento por persona, con consecutivo desde `numero`.
 * Mismas 53 columnas que la hoja "Plano" del Excel.
 */
export function filasP3(p: ParametrosPlano, bs: Beneficiario[]): (string | number)[][] {
  const [a, m, d] = partesFecha(p.fecha);
  const filas: (string | number)[][] = [];
  let n = p.numero;
  for (const b of bs.filter((x) => x.total > 0)) {
    for (const j of [1, 2] as const) {
      const debito = j === 1;
      filas.push([
        "P", 3, n, Number(debito ? p.cuentaGasto : p.cuentaPasivo), debito ? "D" : "C", Math.round(b.total), a, m, d, 0, 0, 0, j, b.centroCosto ?? 1, 0,
        Number(soloNumero(b.documento)) || "", 0, debito ? "OBRA" : "TURNOS EXTRAS", 0, "N", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "", "", "", 0, 0, 0, "",
        `${a}${String(m).padStart(2, "0")}${String(d).padStart(2, "0")}`, Number(p.horaHHMMSS), 0, 0, "", 0, debito ? "N" : "", "", "", 0,
        debito ? "" : "P-3", debito ? "" : n, 1, a, m, d,
      ]);
    }
    n += 1;
  }
  return filas;
}

/**
 * Plano contable L-15 (pago): por persona, débito a la cuenta por pagar y crédito al banco,
 * cruzando contra su P-3. Mismas 43 columnas que la hoja "PlanoTransferencias" del Excel.
 */
export function filasL15(p: ParametrosPlano, bs: Beneficiario[]): (string | number)[][] {
  const [a, m, d] = partesFecha(p.fecha);
  const filas: (string | number)[][] = [];
  let cruce = p.numeroCausado;
  for (const b of bs.filter((x) => x.total > 0)) {
    for (const j of [1, 2] as const) {
      const debito = j === 1;
      filas.push([
        "L", 15, p.numero, Number(debito ? p.cuentaPasivo : p.cuentaBanco), debito ? "D" : "C", Math.round(b.total), a, m, d, 0, 0, 0, j, 1, 0,
        Number(soloNumero(b.documento)) || "", 0, "PAGO EXTRAS", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "",
        "P-3", cruce, 1, a, m, d,
      ]);
    }
    cruce += 1;
  }
  return filas;
}
