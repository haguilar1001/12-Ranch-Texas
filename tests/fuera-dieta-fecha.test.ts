import { describe, expect, it } from "vitest";
import { diasEntre, errorFechaRegistro } from "@/lib/animales/fuera-dieta";

describe("fecha de lo fuera de dieta", () => {
  it("acepta hoy, días anteriores desde el 15/12 y vacío", () => {
    expect(errorFechaRegistro("2026-12-19", "2026-12-19")).toBeNull();
    expect(errorFechaRegistro("2026-12-15", "2026-12-19")).toBeNull();
    expect(errorFechaRegistro(null, "2026-12-19")).toBeNull();
  });
  it("rechaza fechas futuras y anteriores al día 1 del kardex", () => {
    expect(errorFechaRegistro("2026-12-20", "2026-12-19")).toMatch(/futura/);
    expect(errorFechaRegistro("2026-12-14", "2026-12-19")).toMatch(/15\/12\/2026/);
  });
  it("lista los días de un rango, incluidos los extremos", () => {
    expect(diasEntre("2026-12-15", "2026-12-17")).toEqual(["2026-12-15", "2026-12-16", "2026-12-17"]);
    expect(diasEntre("2026-12-18", "2026-12-17")).toEqual([]);
  });
});
