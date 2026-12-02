import { describe, expect, it } from "vitest";
import { validarJornal, resumirSemana } from "../lib/jornales/jornales";
import { diasSemana } from "../lib/extras/extras";

describe("jornales", () => {
  const base = { fecha: "2026-11-30", nombre: "  pedro   perez ", documento: "1.234.567", valor: 60000, descripcion: "Pintó la cerca", unidad: "granja" };

  it("valida y limpia lo que se anota", () => {
    const v = validarJornal(base, "2026-12-02");
    expect(v).toEqual({ ok: true, datos: { fecha: "2026-11-30", nombre: "pedro perez", documento: "1234567", valor: 60000, descripcion: "Pintó la cerca", unidad: "granja" } });
    expect(validarJornal({ ...base, fecha: "2026-12-05" }, "2026-12-02").ok).toBe(false); // día que no ha pasado
    expect(validarJornal({ ...base, valor: 0 }, "2026-12-02").ok).toBe(false);
    expect(validarJornal({ ...base, descripcion: "" }, "2026-12-02").ok).toBe(false);
    expect(validarJornal({ ...base, unidad: "otra" }, "2026-12-02").ok).toBe(false);
    expect(validarJornal({ ...base, documento: "" }, "2026-12-02")).toMatchObject({ ok: true, datos: { documento: null } });
  });

  it("resume la semana por persona, por día y por unidad", () => {
    const dias = diasSemana("2026-11-30");
    const r = resumirSemana([
      { nombre: "PEDRO PEREZ", documento: "1", fecha: "2026-11-30", valor: 60000, unidad: "granja" },
      { nombre: "Pedro Perez", documento: null, fecha: "2026-12-01", valor: 60000, unidad: "parque" },
      { nombre: "ANA RUIZ", documento: null, fecha: "2026-12-01", valor: 50000, unidad: "parque" },
      { nombre: "FUERA", documento: null, fecha: "2026-12-08", valor: 99999, unidad: "parque" },
    ], dias);
    expect(r.filas.map((f) => [f.nombre, f.dias, f.total])).toEqual([["ANA RUIZ", 1, 50000], ["PEDRO PEREZ", 2, 120000]]);
    expect(r.filas[1].documento).toBe("1");
    expect(r.porDia.slice(0, 2)).toEqual([60000, 110000]);
    expect(r.porUnidad).toEqual([{ unidad: "parque", total: 110000 }, { unidad: "granja", total: 60000 }]);
    expect(r.total).toBe(170000);
    expect(r.jornales).toBe(3);
  });
});
