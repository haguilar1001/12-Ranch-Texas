import { describe, expect, it } from "vitest";
import { claseSugerida, validarClase } from "@/lib/caja/clase-egreso";
import { validarMovimiento } from "@/lib/caja/movimientos";

describe("clase de los egresos de caja", () => {
  it("reconoce los recaudos y las devoluciones como los escriben en caja", () => {
    for (const c of ["RECAUDO MARA", "RECUADO MARA", "REACUDO MARA", "RECOGIDA MARA 11:21", "RECZUDO MARA", "RECAUDE CIERRE", "CIERRE DE CAJA", "MONTO MARA", "TRASFERENCIAS", "EFECTIVO ENTREGADO  A LA OFICINA", "ULTIMO RECAUDO ENTREGO EFECTIVO EN OFI"]) {
      expect(claseSugerida(c), c).toBe("recaudo");
    }
    expect(claseSugerida("DEVOLUCION-YUDHIT MARTINEZ")).toBe("devolucion");
    expect(claseSugerida("DEBOLUCIOIN POR DISCAPACIDAD VISIBLE")).toBe("devolucion");
  });
  it("lo que no es claro queda para revisar a mano", () => {
    expect(claseSugerida("DAVID PAGO GASOLINA")).toBeNull();
    expect(claseSugerida("DUVAN")).toBeNull();
  });
  it("un gasto necesita rubro; las demás clases no guardan rubro", () => {
    expect(validarClase("gasto", null).ok).toBe(false);
    expect(validarClase("gasto", "r1")).toEqual({ ok: true, clase: "gasto", rubroId: "r1" });
    expect(validarClase("recaudo", "r1")).toEqual({ ok: true, clase: "recaudo", rubroId: null });
    expect(validarClase("", null).ok).toBe(false);
  });
  it("el egreso en caja exige la clase (y el rubro si es gasto)", () => {
    const base = { tipo: "egreso" as const, monto: 50000, concepto: "Gasolina", beneficiarioId: "b1" };
    expect(validarMovimiento(base)).toMatch(/qué es este egreso/);
    expect(validarMovimiento({ ...base, claseEgreso: "gasto" })).toMatch(/rubro/);
    expect(validarMovimiento({ ...base, claseEgreso: "gasto", rubroId: "r1" })).toBeNull();
    expect(validarMovimiento({ ...base, claseEgreso: "recaudo" })).toBeNull();
    expect(validarMovimiento({ tipo: "ingreso", monto: 1000, concepto: "Base" })).toBeNull();
  });
});
