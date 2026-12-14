import { describe, expect, it } from "vitest";
import { kardexAlimento, type MovKardex } from "../lib/animales/kardex";
import { calcularExistencia } from "../lib/animales/existencia";

const m = (dia: string, hora: string, tipo: MovKardex["tipo"], cantidad_base: number, extra: Partial<MovKardex> = {}): MovKardex =>
  ({ dia, fecha: new Date(`${dia}T${hora}:00-05:00`), tipo, cantidad_base, ...extra });

const MOVS = [
  m("2026-11-20", "10:00", "entrada", 100, { motivo: "COMPRA FE 800" }),
  m("2026-11-28", "07:00", "salida", 30, { consumo: true }),
  m("2026-12-01", "07:00", "salida", 5, { consumo: true }),
  m("2026-12-01", "12:00", "salida", 5, { consumo: true }),
  m("2026-12-03", "12:00", "entrada", 40, { motivo: "COMPRA FE 815" }),
  m("2026-12-05", "09:00", "salida", 2, { motivo: "MERMA" }),
  m("2026-12-10", "08:00", "ajuste", 80, { motivo: "CONTEO" }), // el sistema decía 98: faltaron 18
  m("2026-12-10", "12:00", "salida", 4, { consumo: true }),
  m("2027-01-02", "07:00", "salida", 9, { consumo: true }),
];

describe("kardex de alimentos", () => {
  it("existencia inicial, entradas, salidas, ajuste y final del mes", () => {
    const k = kardexAlimento(MOVS, new Date("2026-12-01T00:00:00-05:00"), new Date("2027-01-01T00:00:00-05:00"));
    expect([k.inicial, k.entradas, k.salidas, k.ajuste, k.final]).toEqual([70, 40, 16, -18, 76]);
    expect(k.inicial + k.entradas - k.salidas + k.ajuste).toBe(k.final);
    // La final coincide con la existencia calculada hasta ese momento.
    expect(k.final).toBe(calcularExistencia(MOVS.filter((x) => x.fecha < new Date("2027-01-01T00:00:00-05:00"))));
  });

  it("una línea por movimiento, con su hora, y el saldo después de cada una", () => {
    const k = kardexAlimento(MOVS, new Date("2026-12-01T00:00:00-05:00"), new Date("2027-01-01T00:00:00-05:00"));
    expect(k.lineas).toHaveLength(6);
    expect(k.lineas.slice(0, 2).map((l) => [l.fecha.toISOString(), l.salida, l.saldo])).toEqual([
      ["2026-12-01T12:00:00.000Z", 5, 65], ["2026-12-01T17:00:00.000Z", 5, 60],
    ]);
  });

  it("si se pide, agrupa el consumo de los animales por día", () => {
    const k = kardexAlimento(MOVS, new Date("2026-12-01T00:00:00-05:00"), new Date("2027-01-01T00:00:00-05:00"), { agruparConsumo: true });
    expect(k.lineas.map((l) => [l.dia, l.concepto, l.entrada, l.salida, l.ajuste, l.saldo])).toEqual([
      ["2026-12-01", "Consumo de los animales", 0, 10, 0, 60],
      ["2026-12-03", "COMPRA FE 815", 40, 0, 0, 100],
      ["2026-12-05", "MERMA", 0, 2, 0, 98],
      ["2026-12-10", "CONTEO", 0, 0, -18, 80],
      ["2026-12-10", "Consumo de los animales", 0, 4, 0, 76],
    ]);
  });
});
