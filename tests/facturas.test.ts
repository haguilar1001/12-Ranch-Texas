import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { leerXmlFactura, abrirZipFactura } from "../lib/facturas/xml";
import { limpiarNit, normalizar, alimentoParecido, precioConIva, revisarSumas } from "../lib/facturas/factura";
import { subtotalSegunFactura } from "../lib/animales/compras";

// Factura de ejemplo (datos inventados) con la forma de la DIAN: AttachedDocument con el Invoice en CDATA.
const linea = (n: number, desc: string, cant: string, unit: string, base: string, iva: string) => `
  <cac:InvoiceLine><cbc:ID>${n}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="94">${cant}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="COP">${base}</cbc:LineExtensionAmount>
    <cac:TaxTotal><cbc:TaxAmount currencyID="COP">${iva}</cbc:TaxAmount></cac:TaxTotal>
    <cac:Item><cbc:Description>${desc}</cbc:Description><cac:SellersItemIdentification><cbc:ID>P${n}</cbc:ID></cac:SellersItemIdentification></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="COP">${unit}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>`;

const INVOICE = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>FE 900</cbc:ID>
  <cbc:UUID schemeName="CUFE-SHA384">abc123</cbc:UUID>
  <cbc:IssueDate>2026-12-01</cbc:IssueDate>
  <cbc:DueDate>2026-12-31</cbc:DueDate>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyTaxScheme><cbc:RegistrationName>PROVEEDOR DE PRUEBA S.A.S.</cbc:RegistrationName><cbc:CompanyID schemeID="7">900111222</cbc:CompanyID></cac:PartyTaxScheme>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:TaxTotal><cbc:TaxAmount currencyID="COP">43869.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="COP">890380.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="COP">890380.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="COP">934249.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="COP">934249.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  ${linea(1, "BRIO POTROS P", "10.00", "87738.00", "877380.00", "43869.00")}
  ${linea(2, "MIKOMAX 200 MG CAJA X 10", "1.00", "13000.00", "13000.00", "0.00")}
</Invoice>`;

const ATTACHED = `<?xml version="1.0" encoding="UTF-8"?>
<AttachedDocument xmlns="urn:oasis:names:specification:ubl:schema:xsd:AttachedDocument-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>FE 900</cbc:ID>
  <cac:Attachment><cac:ExternalReference><cbc:MimeCode>text/xml</cbc:MimeCode><cbc:Description><![CDATA[${INVOICE}]]></cbc:Description></cac:ExternalReference></cac:Attachment>
</AttachedDocument>`;

describe("factura electrónica (XML DIAN)", () => {
  it("lee el Invoice dentro del AttachedDocument", () => {
    const f = leerXmlFactura(ATTACHED);
    expect(f.fuente).toBe("xml");
    expect(f.proveedor).toEqual({ nombre: "PROVEEDOR DE PRUEBA S.A.S.", nit: "900111222" });
    expect(f.numero).toBe("FE 900");
    expect(f.fecha).toBe("2026-12-01");
    expect(f.vence).toBe("2026-12-31");
    expect(f.cufe).toBe("abc123");
    expect(f.lineas).toHaveLength(2);
    expect(f.lineas[0]).toEqual({ descripcion: "BRIO POTROS P", codigo: "P1", cantidad: 10, unidad: "94", valorUnitario: 87738, iva: 43869, total: 921249 });
    expect(f.lineas[1].total).toBe(13000);
    expect(f.subtotal).toBe(890380);
    expect(f.iva).toBe(43869);
    expect(f.total).toBe(934249);
    expect(f.avisos).toEqual([]);
  });

  it("lee el Invoice directo y saca XML y PDF del ZIP", () => {
    expect(leerXmlFactura(INVOICE).total).toBe(934249);
    const zip = zipSync({ "fv0900.xml": strToU8(ATTACHED), "fv0900.pdf": new Uint8Array([0x25, 0x50, 0x44, 0x46]) });
    const z = abrirZipFactura(zip);
    expect(leerXmlFactura(z.xml!).numero).toBe("FE 900");
    expect(z.pdf?.nombre).toBe("fv0900.pdf");
  });

  it("rechaza notas crédito y XML sin factura", () => {
    expect(() => leerXmlFactura(INVOICE.replace(/Invoice/g, "CreditNote"))).toThrow(/nota crédito/);
    expect(() => leerXmlFactura("<Otro><a>1</a></Otro>")).toThrow(/no trae una factura/);
  });
});

describe("cruce con la app", () => {
  it("limpia el NIT y normaliza descripciones", () => {
    expect(limpiarNit("900.111.222-7")).toBe("900111222");
    expect(limpiarNit("900111222")).toBe("900111222");
    expect(limpiarNit(null)).toBeNull();
    expect(normalizar("  Brío   potros p ")).toBe("BRIO POTROS P");
  });

  it("sugiere el alimento más parecido", () => {
    const alimentos = [{ id: "a", nombre: "BRÍO POTROS" }, { id: "b", nombre: "MELAZA" }, { id: "c", nombre: "SUPER TERNERAS" }];
    expect(alimentoParecido("BRIO POTROS P", alimentos)?.id).toBe("a");
    expect(alimentoParecido("MELAZA X 30 KL", alimentos)?.id).toBe("b");
    expect(alimentoParecido("MIKOMAX 200 MG", alimentos)).toBeNull();
  });

  it("la compra suma exactamente lo de la factura (sin perder pesos por redondeo)", () => {
    const precio = precioConIva(921249, 10); // 92125
    expect(precio).toBe(92125);
    expect(subtotalSegunFactura({ cantidad: 10, precio_unitario: precio, subtotal_factura: 921249 })).toBe(921249);
    // Si la persona cambió el precio a mano, manda cantidad × precio.
    expect(subtotalSegunFactura({ cantidad: 10, precio_unitario: 90000, subtotal_factura: 921249 })).toBe(900000);
    expect(subtotalSegunFactura({ cantidad: 2.5, precio_unitario: 100000 })).toBe(250000);
  });

  it("avisa si las líneas no suman el total", () => {
    expect(revisarSumas({ lineas: [{ total: 100 }, { total: 50 }] as never, subtotal: 140, iva: 10, total: 150 })).toEqual([]);
    expect(revisarSumas({ lineas: [{ total: 100 }] as never, subtotal: 140, iva: 10, total: 150 })).toHaveLength(1);
  });
});
