import { describe, expect, it } from "vitest";
import { formatearEntrada, formatearNumero, parseNumero } from "@/lib/dinero/numero";
import { parseCOP } from "@/lib/dinero/cop";
import { aValorPlanilla, resolverReal } from "@/lib/animales/planilla";
import { textoCelda } from "@/lib/animales/dietas";
import type { AlimentoUnidad } from "@/lib/animales/unidades";

describe("parseNumero", () => {
  it.each([
    ["1.000", 1000], ["1.234.567", 1234567], ["$ 1.234.567", 1234567], ["1,5", 1.5], ["0,25", 0.25],
    ["667", 667], ["10.526", 10526], ["1.500,5", 1500.5], ["0.5", 0.5], ["2.25", 2.25], ["1.500.000", 1500000],
  ])("%s -> %s", (t, n) => expect(parseNumero(t)).toBe(n));
  it("vacío o inválido es null", () => {
    expect(parseNumero("")).toBeNull();
    expect(parseNumero("abc")).toBeNull();
    expect(parseNumero(null)).toBeNull();
  });
});

describe("parseCOP (pesos enteros)", () => {
  it.each([["1.234.567", 1234567], ["$ 1.234.567", 1234567], ["1.000", 1000], ["667", 667], ["1.234,56", 1234], ["", 0]])("%s -> %s", (t, n) => expect(parseCOP(t)).toBe(n));
});

describe("formatearNumero", () => {
  it("miles con punto y decimales con coma", () => {
    expect(formatearNumero(1000)).toBe("1.000");
    expect(formatearNumero(34342)).toBe("34.342");
    expect(formatearNumero(1234.5, { max: 2 })).toBe("1.234,5");
    expect(formatearNumero(0.333, { max: 2 })).toBe("0,33");
    expect(formatearNumero(1234567)).toBe("1.234.567");
    expect(formatearNumero(2, { max: 2, min: 2 })).toBe("2,00");
    expect(formatearNumero(-1500)).toBe("-1.500");
    expect(formatearNumero(667)).toBe("667");
  });
  it("va y vuelve por parseNumero", () => {
    for (const n of [0, 5, 667, 1000, 10526, 1234567, 0.5, 1234.5]) expect(parseNumero(formatearNumero(n, { max: 3 }))).toBe(n);
  });
});

describe("formatearEntrada (al escribir)", () => {
  it("pone miles al escribir y respeta la coma", () => {
    expect(formatearEntrada("1000")).toBe("1.000");
    expect(formatearEntrada("1.0005")).toBe("10.005");
    expect(formatearEntrada("1.00")).toBe("100");
    expect(formatearEntrada("1234567")).toBe("1.234.567");
    expect(formatearEntrada("1234,5", 2)).toBe("1.234,5");
    expect(formatearEntrada("1234,567", 2)).toBe("1.234,56");
    expect(formatearEntrada("12,", 2)).toBe("12,");
    expect(formatearEntrada(",5", 2)).toBe("0,5");
    expect(formatearEntrada("12,5", 0)).toBe("12");
    expect(formatearEntrada("007")).toBe("7");
    expect(formatearEntrada("")).toBe("");
  });
});

const alimento = (nombre: string, unidad_medida: string, equivalencia_g: number | null = null) =>
  ({ nombre, unidad_medida, equivalencia_g } as unknown as AlimentoUnidad);

describe("planilla con miles", () => {
  const concentrado = alimento("Concentrado", "g");
  it("lo sugerido sale con separador de miles", () => {
    expect(aValorPlanilla(1000, concentrado)).toBe("1.000");
    expect(aValorPlanilla(667, concentrado)).toBe("667");
  });
  it("resolverReal con lo sugerido formateado devuelve el teórico exacto", () => {
    const r = resolverReal("1.000", 1000, concentrado);
    expect(r?.real).toBe(1000);
    expect(r?.estado).toBe("realizada");
    expect(resolverReal("1000", 1000, concentrado)?.real).toBe(1000);
    expect(resolverReal("667", 667, concentrado)?.real).toBe(667);
    expect(resolverReal("10.526", 10526, concentrado)?.real).toBe(10526);
    expect(resolverReal("800", 1000, concentrado)?.estado).toBe("parcial");
    expect(resolverReal("0", 1000, concentrado)?.estado).toBe("omitida");
  });
  it("textoCelda con miles se lee igual", () => {
    expect(textoCelda(1500)).toBe("1.500");
    expect(textoCelda(0.125)).toBe("0,125");
    expect(parseNumero(textoCelda(1500))).toBe(1500);
  });
});
