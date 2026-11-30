import { describe, expect, it } from "vitest";
import { aplicarAbono, saldoCuenta, edad, resumenEdades, cuotasPendientes, validarAbono, validarContrato, limpiarNit } from "../lib/cxc/cxc";

const HOY = "2026-11-30";

describe("cartera", () => {
  it("el saldo descuenta lo aplicado (sin anuladas) y una anulada no debe nada", () => {
    expect(saldoCuenta(1_000_000, "pendiente", [{ valor: 300_000 }, { valor: 200_000, anulada: true }])).toBe(700_000);
    expect(saldoCuenta(1_000_000, "anulada", [])).toBe(0);
  });
  it("un abono cruza primero la que vence antes y lo que sobra queda a favor", () => {
    const r = aplicarAbono(1_500_000, [{ id: "b", vence: "2026-12-10", saldo: 1_000_000 }, { id: "a", vence: "2026-11-10", saldo: 800_000 }, { id: "c", vence: "2026-10-01", saldo: 0 }]);
    expect(r.aplicaciones).toEqual([{ cuentaId: "a", valor: 800_000 }, { cuentaId: "b", valor: 700_000 }]);
    expect(r.sobrante).toBe(0);
    expect(aplicarAbono(500_000, []).sobrante).toBe(500_000); // anticipo
  });
  it("edades de cartera", () => {
    expect(edad("2026-12-05", HOY)).toBe("al_dia");
    expect(edad("2026-11-20", HOY)).toBe("d1_30");
    expect(edad("2026-09-15", HOY)).toBe("d61_90");
    expect(edad("2026-01-15", HOY)).toBe("mas_90");
    const r = resumenEdades([{ vence: "2026-11-20", saldo: 100 }, { vence: "2026-11-25", saldo: 50 }, { vence: "2026-11-01", saldo: 0 }], HOY);
    expect(r.d1_30).toEqual({ n: 2, total: 150 });
  });
  it("cuotas de arriendo pendientes de cobrar", () => {
    const c = { desde: "2026-08-15", hasta: null, diaCobro: 5, activo: true };
    expect(cuotasPendientes(c, HOY, new Set(["2026-09"]))).toEqual([
      { periodo: "2026-08", fecha: "2026-08-15" }, // arranca después del día de cobro: ese mes se cobra el día de inicio
      { periodo: "2026-10", fecha: "2026-10-05" },
      { periodo: "2026-11", fecha: "2026-11-05" },
    ]);
    expect(cuotasPendientes({ ...c, hasta: "2026-10-31" }, HOY, new Set()).map((x) => x.periodo)).toEqual(["2026-08", "2026-09", "2026-10"]);
    expect(cuotasPendientes({ ...c, diaCobro: 30 }, "2026-11-27", new Set(["2026-08", "2026-09", "2026-10"]))).toEqual([]); // día 28 todavía no llega
    expect(cuotasPendientes({ ...c, activo: false }, HOY, new Set())).toEqual([]);
  });
  it("validaciones", () => {
    expect(validarAbono({ clienteId: "x", fecha: HOY, valor: 10, cuentaId: null }, HOY, true, null).ok).toBe(false);
    expect(validarAbono({ clienteId: "x", fecha: HOY, valor: 10, cuentaId: null }, HOY, false, null).ok).toBe(true);
    expect(validarContrato({ clienteId: "x", descripcion: "Local comidas", cuota: 2_000_000, diaCobro: 31, desde: "2026-01-01", hasta: null }).ok).toBe(false);
    expect(limpiarNit("900.123.456-7")).toBe("9001234567");
  });
});
