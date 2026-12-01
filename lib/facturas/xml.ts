import { XMLParser } from "fast-xml-parser";
import { unzipSync, strFromU8 } from "fflate";
import { limpiarNit, revisarSumas, type FacturaLeida, type LineaLeida } from "./factura";

// Factura electrónica de la DIAN (UBL 2.1). El proveedor la manda en un ZIP con el PDF y un XML.
// El XML suele ser un AttachedDocument (contenedor) que trae la factura (Invoice) dentro de un
// CDATA; a veces viene el Invoice directo. Los datos del XML son los oficiales: no hay que adivinar.

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true,
  isArray: (nombre) => ["InvoiceLine", "TaxTotal", "TaxSubtotal", "Attachment", "PaymentMeans"].includes(nombre),
});

type Nodo = Record<string, unknown> | undefined;
const hijo = (n: unknown, ...ruta: string[]): unknown => ruta.reduce<unknown>((x, k) => (x && typeof x === "object" ? (Array.isArray(x) ? x[0] : x)?.[k as never] : undefined), n);
const texto = (n: unknown): string | null => {
  if (n === undefined || n === null) return null;
  if (Array.isArray(n)) return texto(n[0]);
  if (typeof n === "object") return texto((n as Record<string, unknown>)["#text"]);
  const s = String(n).trim();
  return s || null;
};
const num = (n: unknown): number => {
  const s = texto(n);
  if (!s) return 0;
  const v = Number(s.replace(/,/g, ""));
  return Number.isFinite(v) ? v : 0;
};
const pesos = (n: unknown) => Math.round(num(n));
const fecha = (n: unknown) => { const s = texto(n); return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; };

export class ErrorFactura extends Error {}

/** Encuentra el Invoice dentro del XML (directo o dentro de un AttachedDocument). */
function invoiceDe(xml: string): { invoice: Record<string, unknown>; tipo: string } {
  const doc = parser.parse(xml) as Record<string, unknown>;
  for (const tipo of ["Invoice", "CreditNote", "DebitNote"]) if (doc[tipo]) return { invoice: doc[tipo] as Record<string, unknown>, tipo };
  const ad = doc.AttachedDocument as Nodo;
  if (ad) {
    for (const att of (ad.Attachment as unknown[]) ?? []) {
      const desc = texto(hijo(att, "ExternalReference", "Description"));
      if (desc && /<(\w+:)?(Invoice|CreditNote|DebitNote)[\s>]/.test(desc)) return invoiceDe(desc);
    }
  }
  throw new ErrorFactura("El XML no trae una factura electrónica (Invoice).");
}

/** Lee el XML de una factura electrónica DIAN. */
export function leerXmlFactura(xml: string): FacturaLeida {
  const { invoice: inv, tipo } = invoiceDe(xml);
  if (tipo !== "Invoice") throw new ErrorFactura(tipo === "CreditNote" ? "Es una nota crédito, no una factura." : "Es una nota débito, no una factura.");

  const sup = hijo(inv, "AccountingSupplierParty", "Party");
  const nombre =
    texto(hijo(sup, "PartyTaxScheme", "RegistrationName")) ?? texto(hijo(sup, "PartyLegalEntity", "RegistrationName")) ?? texto(hijo(sup, "PartyName", "Name")) ?? "";
  const nit = limpiarNit(texto(hijo(sup, "PartyTaxScheme", "CompanyID")) ?? texto(hijo(sup, "PartyLegalEntity", "CompanyID")));

  const lineas: LineaLeida[] = ((inv.InvoiceLine as unknown[]) ?? []).map((l) => {
    const cantidad = num(hijo(l, "InvoicedQuantity")) || 1;
    const base = num(hijo(l, "LineExtensionAmount"));
    const impuestos = (((l as Record<string, unknown>).TaxTotal as unknown[] | undefined) ?? []).reduce<number>((t, x) => t + num(hijo(x, "TaxAmount")), 0);
    const unidad = (hijo(l, "InvoicedQuantity") as Record<string, unknown> | undefined)?.["@unitCode"];
    return {
      descripcion: texto(hijo(l, "Item", "Description")) ?? texto(hijo(l, "Item", "Name")) ?? "",
      codigo: texto(hijo(l, "Item", "SellersItemIdentification", "ID")) ?? texto(hijo(l, "Item", "StandardItemIdentification", "ID")),
      cantidad,
      unidad: unidad ? String(unidad) : null,
      valorUnitario: pesos(hijo(l, "Price", "PriceAmount")) || Math.round(base / cantidad),
      iva: Math.round(impuestos),
      total: Math.round(base + impuestos),
    };
  });

  const tot = hijo(inv, "LegalMonetaryTotal");
  const iva = ((inv.TaxTotal as unknown[]) ?? []).reduce<number>((t, x) => t + num(hijo(x, "TaxAmount")), 0);
  const vence = fecha(hijo(inv, "DueDate")) ?? ((inv.PaymentMeans as unknown[]) ?? []).map((p) => fecha(hijo(p, "PaymentDueDate"))).find(Boolean) ?? null;

  const f: FacturaLeida = {
    fuente: "xml",
    proveedor: { nombre, nit },
    numero: texto(hijo(inv, "ID")),
    fecha: fecha(hijo(inv, "IssueDate")),
    vence,
    lineas,
    subtotal: pesos(hijo(tot, "LineExtensionAmount")) || pesos(hijo(tot, "TaxExclusiveAmount")),
    iva: Math.round(iva),
    total: pesos(hijo(tot, "PayableAmount")) || pesos(hijo(tot, "TaxInclusiveAmount")),
    cufe: texto(hijo(inv, "UUID")),
    avisos: [],
  };
  f.avisos = revisarSumas(f);
  return f;
}

/** Del ZIP de la factura electrónica: el XML de la factura y, si viene, el PDF. */
export function abrirZipFactura(bytes: Uint8Array): { xml: string | null; pdf: { nombre: string; bytes: Uint8Array } | null } {
  let archivos: Record<string, Uint8Array>;
  try {
    archivos = unzipSync(bytes);
  } catch {
    throw new ErrorFactura("No se pudo abrir el ZIP.");
  }
  let xml: string | null = null;
  let pdf: { nombre: string; bytes: Uint8Array } | null = null;
  for (const [nombre, contenido] of Object.entries(archivos)) {
    const base = nombre.split("/").pop() ?? nombre;
    if (/\.xml$/i.test(base)) {
      const t = strFromU8(contenido);
      // Si hay varios XML (p. ej. la respuesta de la DIAN), se queda con el que trae la factura.
      const traeFactura = (x: string) => /<(\w+:)?Invoice[\s>]|&lt;(\w+:)?Invoice[\s&]/.test(x) || /Invoice/.test(x);
      if (!xml || (traeFactura(t) && !traeFactura(xml))) xml = t;
    } else if (/\.pdf$/i.test(base) && !pdf) pdf = { nombre: base, bytes: contenido };
  }
  return { xml, pdf };
}
