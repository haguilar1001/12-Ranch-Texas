import { describe, expect, it } from "vitest";
import { validarFilas, rubroSugerido, filaVacia } from "../lib/gastos/rapido";

const HOY = "2026-11-30";
const RUBROS = new Set(["r1", "r2"]);

describe("gasto rápido", () => {
  const f = { fecha: HOY, tercero: " masser sas ", rubroId: "r1", descripcion: "gasolina karts", valor: 80_000 };
  it("acepta filas buenas, ignora vacías y suma el total", () => {
    const r = validarFilas([f, {}, { fecha: HOY, tercero: "", rubroId: "", descripcion: "", valor: 0 }, { ...f, valor: 20_000 }], HOY, RUBROS, null);
    expect(r.ok && r.total).toBe(100_000);
    expect(r.ok && r.filas[0].tercero).toBe("MASSER SAS");
    expect(r.ok && r.filas.length).toBe(2);
  });
  it("reporta cada fila con problema con su número", () => {
    const r = validarFilas([f, { ...f, rubroId: "x" }, { ...f, valor: 0 }, { ...f, fecha: "2026-12-01" }], HOY, RUBROS, null);
    expect(!r.ok && r.errores.map((e) => e.fila)).toEqual([2, 3, 4]);
  });
  it("respeta la fecha inicial de la cuenta y exige al menos una fila", () => {
    expect(validarFilas([f], HOY, RUBROS, "2026-12-01").ok).toBe(false);
    expect(validarFilas([{}], HOY, RUBROS, null).ok).toBe(false);
    expect(filaVacia({ descripcion: "  " })).toBe(true);
  });
  it("sugiere el rubro más usado por cada tercero", () => {
    expect(rubroSugerido([{ tercero: "MASSER SAS", rubroId: "r1", n: 3 }, { tercero: "masser sas", rubroId: "r2", n: 40 }])).toEqual({ "MASSER SAS": "r2" });
  });
});
