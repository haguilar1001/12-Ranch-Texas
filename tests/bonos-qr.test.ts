import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { leerPayloadBono, payloadBono } from "../lib/bonos/qr";
import { pdfBonos } from "../lib/bonos/qr-pdf";
import { codigoBono, esSoloBonos } from "../lib/bonos/taquilla";
import { verificarPayload, construirPayload } from "../lib/qr/firma";

const ID = "3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5b";
const CLAVE = "clave-de-prueba";

describe("QR de bonos", () => {
  it("va y vuelve, aunque el lector lo mande en minúscula o con espacios", () => {
    const p = payloadBono(ID, CLAVE);
    expect(p).toMatch(/^RTB[0-9A-F]{64}$/); // sin guiones: no depende del idioma del teclado del lector
    expect(leerPayloadBono(p, CLAVE)).toBe(ID);
    expect(leerPayloadBono(` ${p.toLowerCase()}\n`, CLAVE)).toBe(ID);
  });
  it("rechaza lo alterado, lo inventado y lo firmado con otra clave", () => {
    const p = payloadBono(ID, CLAVE);
    expect(leerPayloadBono(p.slice(0, -1) + (p.endsWith("0") ? "1" : "0"), CLAVE)).toBeNull();
    expect(leerPayloadBono(p.replace("3F2B", "3F2C"), CLAVE)).toBeNull();
    expect(leerPayloadBono(p, "otra")).toBeNull();
    expect(leerPayloadBono("", CLAVE)).toBeNull();
  });
  it("un bono no sirve de manilla ni una manilla de bono", () => {
    expect(verificarPayload(payloadBono(ID, CLAVE), CLAVE).valido).toBe(false);
    expect(leerPayloadBono(construirPayload(ID, CLAVE), CLAVE)).toBeNull();
  });
  it("código visible", () => {
    expect(codigoBono(20260001, 7)).toBe("20260001-0007");
  });
  it("el PDF trae una página por bono y aguanta nombres largos y caracteres raros", async () => {
    const bonos = [1, 2, 3].map((n) => ({ payload: payloadBono(ID, CLAVE), codigo: codigoBono(20260001, n), paquete: "NIÑO 🤠", descripcion: n === 1 ? "x".repeat(200) : null }));
    const pdf = await pdfBonos({ empresa: "PEÑA & CÍA LTDA — ВТБ", vence: "2027-02-28", bonos });
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(3);
  });
});

describe("celular opcional", () => {
  it("solo cuando el tiquete es únicamente de bonos", () => {
    expect(esSoloBonos({ lineas: [], bonos_qr: ["x"] })).toBe(true);
    expect(esSoloBonos({ lineas: [], bonos: [{}] })).toBe(true);
    expect(esSoloBonos({ lineas: [{}], bonos_qr: ["x"] })).toBe(false);
    expect(esSoloBonos({ lineas: [] })).toBe(false);
  });
});
