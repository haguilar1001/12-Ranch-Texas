import { describe, expect, it } from "vitest";
import { pluralizarUnidad, textoCompra, textoConsumo, textoPeso, unidadBase, unidadConsumo, type AlimentoUnidad } from "../lib/animales/unidades";
import { describirRacion } from "../lib/animales/racion";

const HENO: AlimentoUnidad = { unidad_medida: "paca", equivalencia_g: 15_000, costo_unitario: 17_500, consumo_en_unidad_compra: true };
const PODIUM: AlimentoUnidad = { unidad_medida: "bulto", equivalencia_g: 40_000, costo_unitario: 87_260 };
const SIN_EQUIV: AlimentoUnidad = { unidad_medida: "bulto", equivalencia_g: null };
const ACEITE: AlimentoUnidad = { unidad_medida: "litro", equivalencia_g: 1000 };
const KILO: AlimentoUnidad = { unidad_medida: "kg", equivalencia_g: null };

describe("unidad de consumo", () => {
  it("gramos para todos menos lo que se consume en su unidad de compra", () => {
    expect(unidadConsumo(PODIUM)).toEqual({ unidad: "g", base: 1, decimales: 0 });
    expect(unidadConsumo(HENO)).toEqual({ unidad: "paca", base: 15_000, decimales: 2 });
    expect(unidadConsumo(ACEITE).unidad).toBe("ml");
  });
  it("la marca sin equivalencia no sirve: cae a gramos", () => {
    expect(unidadConsumo({ unidad_medida: "paca", equivalencia_g: null, consumo_en_unidad_compra: true }).unidad).toBe("g");
  });
  it("unidad base", () => {
    expect(unidadBase(PODIUM)).toBe("g");
    expect(unidadBase(ACEITE)).toBe("ml");
    expect(unidadBase({ unidad_medida: "unidad", equivalencia_g: null })).toBe("und");
  });
  it("textoConsumo: gramos con miles; paca con hasta 2 decimales", () => {
    expect(textoConsumo(3000, PODIUM)).toBe("3.000 g");
    expect(textoConsumo(800, PODIUM)).toBe("800 g");
    expect(textoConsumo(15_000, HENO)).toBe("1 paca");
    expect(textoConsumo(7_500, HENO)).toBe("0,5 pacas");
    expect(textoConsumo(5_000, HENO)).toBe("0,33 pacas");
    expect(textoConsumo(30_000, HENO)).toBe("2 pacas");
  });
});

describe("unidad de compra", () => {
  it("textoCompra: hasta 2 decimales, singular y plural, negativos", () => {
    expect(textoCompra(40_000 * 42, PODIUM)).toBe("42 bultos");
    expect(textoCompra(38_800, PODIUM)).toBe("0,97 bultos");
    expect(textoCompra(40_000, PODIUM)).toBe("1 bulto");
    expect(textoCompra(-16_800, PODIUM)).toBe("-0,42 bultos");
    expect(textoCompra(302 * 15_000, HENO)).toBe("302 pacas");
    expect(textoCompra(0, PODIUM)).toBe("0 bultos");
  });
  it("sin equivalencia cae a peso; kg se queda en kg", () => {
    expect(textoCompra(2_500, SIN_EQUIV)).toBe("2,5 kg");
    expect(textoCompra(12_000, KILO)).toBe("12 kg");
  });
  it("textoPeso: dato secundario en g / kg / L", () => {
    expect(textoPeso(40_000, PODIUM)).toBe("40 kg");
    expect(textoPeso(800, PODIUM)).toBe("800 g");
    expect(textoPeso(1_500, ACEITE)).toBe("1,5 L");
  });
  it("plurales", () => {
    expect(pluralizarUnidad("saco", 2)).toBe("sacos");
    expect(pluralizarUnidad("unidad", 3)).toBe("unidades");
    expect(pluralizarUnidad("g", 5)).toBe("g");
    expect(pluralizarUnidad("paca", 1)).toBe("paca");
  });
});

describe("resumen de la ración", () => {
  it("sale en unidad de consumo", () => {
    expect(describirRacion({ cantidad: 3000, unidad: "g", modo: "individual", frecuencia: "diaria" }, PODIUM)).toBe("3.000 g por cabeza · diaria");
    expect(describirRacion({ cantidad: 15_000, unidad: "g", modo: "individual", frecuencia: "diaria" }, HENO)).toBe("1 paca por cabeza · diaria");
  });
});
