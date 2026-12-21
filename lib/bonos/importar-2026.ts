// Carga del SALDO PENDIENTE de los bonos empresariales 2026 desde el Excel del dueño
// ("REDENCION DE BONOS EMPRESARIALES RANCH TEXAS"). PURO: lee filas ya sacadas del libro y calcula
// qué se carga; la base de datos la toca scripts/importar-bonos-2026.ts.
//
// Reglas (dueño, 2026-12-21):
//  · Se carga solo el saldo: por lote y paquete, saldo = entregado − redimido, nunca negativo.
//  · El dueño del lote es la EMPRESA de la hoja VentaBonos (CONFAMILIAR = COMFAMILIAR).
//  · Lote 5 (ITALCOL, REDENCIONES EVENTOS): sus redenciones quedaron anotadas como OPCION 1 / OPCION 4;
//    cuentan contra REDENCIONES EVENTOS del lote 5.
//  · Redenciones contra un lote/paquete sin entrega se ignoran (se informan).
//  · Valor unitario = PARQUE/CANT y REST./CANT de la fila más reciente del lote y paquete.

import * as XLSX from "xlsx";

// ------------------------------------------------------------------ Normalización

/** Mayúsculas, sin tildes (Ñ → N), sin el carácter roto del Excel (�), espacios simples. */
export function normalizarTexto(s: unknown): string {
  return String(s ?? "")
    .replace(/\uFFFD/g, "N")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().replace(/\s+/g, " ").trim();
}

/** Nombre canónico de la empresa: CONFAMILIAR y COMFAMILIAR son la misma. */
export function normalizarEmpresa(s: unknown): string {
  const n = normalizarTexto(s);
  return n === "CONFAMILIAR" ? "COMFAMILIAR" : n;
}

/** Clave del paquete para compararlo con el catálogo: "OPCION 4 NI�OS " → "OPCION 4 NINOS"; CORTESIAS → CORTESIA. */
export function clavePaquete(s: unknown): string {
  const n = normalizarTexto(s);
  return n === "CORTESIAS" ? "CORTESIA" : n;
}

/** ¿Una empresa del Excel es la misma que un cliente de la app? Igual, o contenida como palabras completas. */
export function empresaCoincide(excel: string, nombreApp: string): boolean {
  const e = normalizarEmpresa(excel);
  const a = normalizarTexto(nombreApp).replace(/CONFAMILIAR/g, "COMFAMILIAR");
  if (!e || !a) return false;
  return ` ${a} `.includes(` ${e} `);
}

/** Tipo de cliente para las empresas que hay que crear: las cajas de compensación aparte. */
export function tipoClienteSugerido(empresa: string): "caja_compensacion" | "empresa" {
  const n = normalizarEmpresa(empresa);
  return /^(COMFAMILIAR|CAJACOPI|COMFENALCO|COMBARRANQUILLA|COMFACOR|COMFASUCRE|CAJAMAG|COMFAMA|COMPENSAR|COLSUBSIDIO|CAFAM)\b/.test(n) ? "caja_compensacion" : "empresa";
}

/** Serial de fecha de Excel → "YYYY-MM-DD" (el libro trae una fracción de hora que no importa). */
export function serialAFecha(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v.trim())) return v.trim().slice(0, 10);
  return null;
}

const entero = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : null;
};

// ------------------------------------------------------------------ Filas del Excel

export interface FilaVenta {
  fila: number; empresa: string; paqueteExcel: string; paquete: string; lote: number; fecha: string;
  cantidad: number; parque: number; restaurante: number; vence: string | null; beneficiario: string | null;
}
export interface FilaRedencion { fila: number; empresa: string; paquete: string; lote: number; fecha: string | null; cantidad: number }
export interface Libro { ventas: FilaVenta[]; redenciones: FilaRedencion[]; avisos: string[] }

/** Busca la fila de encabezado (la que tiene EMPRESA y LOTE) y devuelve índice de columna por nombre. */
function encabezado(filas: unknown[][], hoja: string) {
  const i = filas.findIndex((f) => {
    const n = (f ?? []).map(normalizarTexto);
    return n.includes("EMPRESA") && n.includes("LOTE");
  });
  if (i < 0) throw new Error(`La hoja ${hoja} no tiene el encabezado EMPRESA / LOTE.`);
  const nombres = (filas[i] ?? []).map(normalizarTexto);
  const col = (...alias: string[]) => {
    const c = nombres.findIndex((n) => alias.some((a) => n === a || n.startsWith(a)));
    if (c < 0) throw new Error(`La hoja ${hoja} no tiene la columna ${alias[0]}.`);
    return c;
  };
  return { i, nombres, col };
}

/** Lee las hojas VentaBonos y Redenciones del libro. */
export function leerLibro(datos: Buffer | Uint8Array): Libro {
  const wb = XLSX.read(datos, { type: "buffer" });
  const hoja = (n: string) => {
    const s = wb.Sheets[n];
    if (!s) throw new Error(`El libro no tiene la hoja «${n}».`);
    // Número de fila real de Excel de la primera fila leída (la hoja puede arrancar en la fila 2).
    const inicio = XLSX.utils.decode_range(s["!ref"] ?? "A1").s.r + 1;
    return Object.assign(XLSX.utils.sheet_to_json<unknown[]>(s, { header: 1, raw: true, defval: null }), { inicio });
  };
  const avisos: string[] = [];

  const fv = hoja("VentaBonos");
  const hv = encabezado(fv, "VentaBonos");
  const c = {
    emp: hv.col("EMPRESA"), paq: hv.col("PAQUETE"), lote: hv.col("LOTE"), fecha: hv.col("FECHA DE ENTREGA"),
    cant: hv.col("CANT"), parque: hv.col("PARQUE"), rest: hv.col("REST"), vence: hv.col("FECHA DE VIGENCIA"),
  };
  // Beneficiario (ITALCOL, RAMA JUDICIAL, BANCOLOMBIA…): "Columna1" y la primera columna sin nombre después de MES.
  const iMes = hv.nombres.indexOf("MES");
  const colsBenef = hv.nombres.map((n, j) => ({ n, j })).filter(({ n, j }) => j > iMes && (n === "COLUMNA1" || n === "")).map(({ j }) => j).slice(0, 2);
  const ventas: FilaVenta[] = [];
  fv.slice(hv.i + 1).forEach((f, k) => {
    const fila = fv.inicio + hv.i + 1 + k;
    if (!f || !normalizarTexto(f[c.emp])) return;
    const lote = entero(f[c.lote]);
    const fecha = serialAFecha(f[c.fecha]);
    const cantidad = entero(f[c.cant]) ?? 0;
    if (lote === null || !fecha) { avisos.push(`VentaBonos fila ${fila}: sin lote o sin fecha de entrega; se ignora.`); return; }
    if (cantidad <= 0) { avisos.push(`VentaBonos fila ${fila}: lote ${lote} ${normalizarTexto(f[c.paq])} sin cantidad; se ignora.`); return; }
    const benef = [...new Set(colsBenef.map((j) => normalizarTexto(f[j])).filter(Boolean))].join(" ") || null;
    ventas.push({
      fila, empresa: normalizarEmpresa(f[c.emp]), paqueteExcel: normalizarTexto(f[c.paq]), paquete: clavePaquete(f[c.paq]), lote, fecha, cantidad,
      parque: entero(f[c.parque]) ?? 0, restaurante: entero(f[c.rest]) ?? 0, vence: serialAFecha(f[c.vence]), beneficiario: benef,
    });
  });

  const fr = hoja("Redenciones");
  const hr = encabezado(fr, "Redenciones");
  const r = { emp: hr.col("EMPRESA"), paq: hr.col("PAQUETE"), lote: hr.col("LOTE"), fecha: hr.col("FECHA DE REDENCION"), cant: hr.col("CANT") };
  const redenciones: FilaRedencion[] = [];
  fr.slice(hr.i + 1).forEach((f, k) => {
    const fila = fr.inicio + hr.i + 1 + k;
    if (!f || !normalizarTexto(f[r.emp])) return;
    const lote = entero(f[r.lote]);
    const cantidad = entero(f[r.cant]) ?? 0;
    if (lote === null) { avisos.push(`Redenciones fila ${fila}: sin lote; se ignora.`); return; }
    if (cantidad <= 0) return;
    redenciones.push({ fila, empresa: normalizarEmpresa(f[r.emp]), paquete: clavePaquete(f[r.paq]), lote, fecha: serialAFecha(f[r.fecha]), cantidad });
  });
  return { ventas, redenciones, avisos };
}

// ------------------------------------------------------------------ Cálculo del saldo

/** Redenciones que se anotaron con otro paquete y cuentan contra el único paquete entregado del lote. */
export const REASIGNAR_REDENCIONES: { lote: number; paquete: string }[] = [{ lote: 5, paquete: "REDENCIONES EVENTOS" }];

export interface LineaSaldo {
  paquete: string; entregado: number; redimido: number; saldo: number;
  /** Redimido de más (redimido − entregado cuando pasa): queda en 0, no negativo. */
  exceso: number;
  valorParque: number; valorRestaurante: number; descripcion: string | null;
}
export interface LoteSaldo { anio: number; lote: number; empresa: string; fechaEntrega: string; vence: string; lineas: LineaSaldo[] }
export interface Ignorada { lote: number; paquete: string; cantidad: number; motivo: string }
export interface ResultadoSaldo {
  lotes: LoteSaldo[];
  /** Redenciones contra lote/paquete sin entrega en el Excel. */
  ignoradas: Ignorada[];
  /** Diferencias que el dueño debe ver (empresa, precio, fechas). */
  avisos: string[];
  totales: { entregado: number; redimidoContado: number; pendiente: number; exceso: number; parque: number; restaurante: number };
}

const k = (lote: number, paquete: string) => `${lote}|${paquete}`;

export function calcularSaldos(ventas: FilaVenta[], redenciones: FilaRedencion[], anio = 2026): ResultadoSaldo {
  const avisos: string[] = [];
  // Entregas por lote + paquete.
  const ent = new Map<string, { lote: number; paquete: string; cantidad: number; filas: FilaVenta[] }>();
  const duenos = new Map<number, Set<string>>();
  for (const v of ventas) {
    if (!v.fecha.startsWith(`${anio}-`)) { avisos.push(`VentaBonos fila ${v.fila}: entrega del ${v.fecha}, fuera de ${anio}; no se carga.`); continue; }
    if (v.vence && v.vence !== `${anio}-12-31`) avisos.push(`VentaBonos fila ${v.fila}: lote ${v.lote} vence ${v.vence} en el Excel; se carga con vencimiento ${anio}-12-31.`);
    const x = ent.get(k(v.lote, v.paquete)) ?? { lote: v.lote, paquete: v.paquete, cantidad: 0, filas: [] };
    x.cantidad += v.cantidad; x.filas.push(v);
    ent.set(k(v.lote, v.paquete), x);
    (duenos.get(v.lote) ?? duenos.set(v.lote, new Set()).get(v.lote)!).add(v.empresa);
  }
  const duenoDe = new Map<number, string>();
  for (const [lote, s] of duenos) {
    const lista = [...s];
    if (lista.length > 1) avisos.push(`Lote ${lote}: VentaBonos lo da a varias empresas (${lista.join(", ")}); se toma ${lista[0]}.`);
    duenoDe.set(lote, lista[0]);
  }

  // Redenciones por lote + paquete (con la regla del lote 5).
  const red = new Map<string, number>();
  const ignoradasMap = new Map<string, Ignorada>();
  const empDif = new Map<string, number>();
  let redimidoContado = 0;
  for (const r of redenciones) {
    const reasig = REASIGNAR_REDENCIONES.find((x) => x.lote === r.lote);
    const paquete = reasig ? reasig.paquete : r.paquete;
    const clave = k(r.lote, paquete);
    if (!ent.has(clave)) {
      const motivo = duenoDe.has(r.lote) ? "el lote existe pero sin entrega de ese paquete" : "lote sin entrega en VentaBonos";
      const g = ignoradasMap.get(clave) ?? { lote: r.lote, paquete, cantidad: 0, motivo };
      g.cantidad += r.cantidad; ignoradasMap.set(clave, g);
      continue;
    }
    red.set(clave, (red.get(clave) ?? 0) + r.cantidad);
    redimidoContado += r.cantidad;
    const dueno = duenoDe.get(r.lote)!;
    if (r.empresa !== dueno && r.empresa !== "REDENCIONES EVENTOS") {
      const d = `Lote ${r.lote}: redenciones a nombre de ${r.empresa}, pero el lote es de ${dueno} (se cuentan contra el lote)`;
      empDif.set(d, (empDif.get(d) ?? 0) + r.cantidad);
    }
  }
  for (const [d, n] of empDif) avisos.push(`${d}: ${n} bonos.`);

  // Saldo por lote.
  const porLote = new Map<number, LoteSaldo>();
  const tot = { entregado: 0, redimidoContado, pendiente: 0, exceso: 0, parque: 0, restaurante: 0 };
  const claves = [...ent.values()].sort((a, b) => a.lote - b.lote || a.paquete.localeCompare(b.paquete));
  for (const e of claves) {
    const redimido = red.get(k(e.lote, e.paquete)) ?? 0;
    const saldo = Math.max(0, e.cantidad - redimido);
    const exceso = Math.max(0, redimido - e.cantidad);
    // Precio unitario de la fila más reciente (y avisa si hay filas con otro precio).
    const filas = [...e.filas].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.fila - b.fila);
    const precio = (f: FilaVenta) => ({ p: Math.round(f.parque / f.cantidad), r: Math.round(f.restaurante / f.cantidad) });
    const ult = precio(filas[filas.length - 1]);
    const distintos = new Set(filas.map((f) => { const x = precio(f); return `${x.p}/${x.r}`; }));
    if (distintos.size > 1) avisos.push(`Lote ${e.lote} ${e.paquete}: precios distintos entre filas (${[...distintos].join(", ")}); se usa el más reciente ${ult.p}/${ult.r}.`);
    for (const f of filas) {
      const x = precio(f);
      if (x.p * f.cantidad !== f.parque || x.r * f.cantidad !== f.restaurante) avisos.push(`VentaBonos fila ${f.fila}: PARQUE/REST. no se dividen exacto por la cantidad (${f.parque}/${f.restaurante} ÷ ${f.cantidad}).`);
    }
    if (exceso > 0) avisos.push(`Lote ${e.lote} ${e.paquete}: redimidos de más (${e.cantidad} entregados, ${redimido} redimidos); queda en 0.`);
    tot.entregado += e.cantidad; tot.exceso += exceso;

    const lote = porLote.get(e.lote) ?? { anio, lote: e.lote, empresa: duenoDe.get(e.lote)!, fechaEntrega: filas[0].fecha, vence: `${anio}-12-31`, lineas: [] };
    if (filas[0].fecha < lote.fechaEntrega) lote.fechaEntrega = filas[0].fecha;
    const descripcion = [...new Set(filas.map((f) => f.beneficiario).filter(Boolean))].join(" · ") || null;
    lote.lineas.push({ paquete: e.paquete, entregado: e.cantidad, redimido, saldo, exceso, valorParque: ult.p, valorRestaurante: ult.r, descripcion });
    porLote.set(e.lote, lote);
    tot.pendiente += saldo; tot.parque += saldo * ult.p; tot.restaurante += saldo * ult.r;
  }
  const ignoradas = [...ignoradasMap.values()].sort((a, b) => a.lote - b.lote || a.paquete.localeCompare(b.paquete));
  return { lotes: [...porLote.values()].sort((a, b) => a.lote - b.lote), ignoradas, avisos, totales: tot };
}

/** Lotes a cargar: solo los que tienen saldo, y en ellos solo las líneas con saldo. */
export function lotesConSaldo(lotes: LoteSaldo[]): LoteSaldo[] {
  return lotes.map((l) => ({ ...l, lineas: l.lineas.filter((x) => x.saldo > 0) })).filter((l) => l.lineas.length > 0);
}
