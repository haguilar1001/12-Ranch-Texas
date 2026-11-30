import { describe, expect, it } from "vitest";
import { diasSinUso, resumirActividad, resumenCambio, ID_SISTEMA } from "@/lib/reportes/actividad";

describe("uso de la app", () => {
  it("días sin usar: desde lo último (registro o ingreso) hasta hoy", () => {
    expect(diasSinUso("2026-11-30", "2026-11-30")).toBe(0);
    expect(diasSinUso("2026-11-30", "2026-11-20", "2026-11-25T15:00:00.000Z")).toBe(5);
    expect(diasSinUso("2026-11-30", null, undefined)).toBeNull();
  });
  it("junta por usuario y deja al sistema aparte y al final", () => {
    const u = new Map([["a", { nombre: "ANA", rol: "cajero", ultimo_ingreso: null }], ["b", { nombre: "BETO", rol: "granja", ultimo_ingreso: null }]]);
    const r = resumirActividad([
      { u: "a", m: "Taquilla · ventas", d: "2026-11-01", n: 10 },
      { u: "a", m: "Taquilla · ventas", d: "2026-11-02", n: 5 },
      { u: "a", m: "__cambio", d: "2026-11-02", n: 2 },
      { u: "b", m: "Granja · alimentación", d: "2026-11-03", n: 30 },
      { u: "sistema", m: "Granja · alimentación", d: "2026-11-03", n: 99 },
      { u: "a", m: "__ingreso", d: "2026-11-04", n: 3 },
    ], u);
    expect(r.usuarios.map((x) => [x.nombre, x.registros, x.cambios, x.ingresos, x.diasActivos])).toEqual([
      ["BETO", 30, 0, 0, 1], ["ANA", 15, 2, 3, 3], ["Sistema y cargas automáticas", 99, 0, 0, 1],
    ]);
    expect(r.usuarios.at(-1)!.id).toBe(ID_SISTEMA);
    expect(r.totalRegistros).toBe(144);
  });
  it("resumen de un cambio: antes → después solo de lo que cambió", () => {
    expect(resumenCambio({ estado: "activa", valor: 5 }, { estado: "anulada", valor: 5, motivo: "error" })).toBe("estado: activa → anulada · motivo: error");
    expect(resumenCambio(null, { nombre: "X" })).toBe("nombre: X");
  });
});
