import { describe, expect, it } from "vitest";
import {
  calcularRetencion, vencimientoSegun, saldoFactura, tramo, resumenVencimientos, validarPago, resumenRetenciones, tarifaTexto,
} from "../lib/cxp/cxp";

const UVT = 52_374;
const HOY = "2026-11-30";

describe("retenciones", () => {
  const compras = { tarifaPbs: 250, baseMinimaUvt: 10 }; // 2,5% desde 10 UVT = $523.740
  it("calcula sobre la base cuando supera la base mínima", () => {
    expect(calcularRetencion(1_000_000, compras, UVT)).toBe(25_000);
  });
  it("no retiene por debajo de la base mínima, sin concepto o con tarifa cero", () => {
    expect(calcularRetencion(500_000, compras, UVT)).toBe(0);
    expect(calcularRetencion(1_000_000, null, UVT)).toBe(0);
    expect(calcularRetencion(1_000_000, { tarifaPbs: 0, baseMinimaUvt: 0 }, UVT)).toBe(0);
  });
  it("honorarios sin base mínima y redondeo al peso", () => {
    expect(calcularRetencion(333_333, { tarifaPbs: 1100, baseMinimaUvt: 0 }, UVT)).toBe(36_667);
    expect(tarifaTexto(250)).toBe("2,5%");
  });
  it("resume por concepto para declarar", () => {
    const r = resumenRetenciones([
      { tipo: "retefuente", concepto: "COMPRAS", base: 1_000_000, valor: 25_000 },
      { tipo: "retefuente", concepto: "COMPRAS", base: 2_000_000, valor: 50_000 },
      { tipo: "retefuente", concepto: "SERVICIOS", base: 100_000, valor: 0 },
    ]);
    expect(r).toEqual([{ tipo: "retefuente", concepto: "COMPRAS", base: 3_000_000, valor: 75_000, n: 2 }]);
  });
});

describe("saldos y vencimientos", () => {
  it("el vencimiento suma los días de crédito del proveedor", () => {
    expect(vencimientoSegun("2026-11-20", "credito_30")).toBe("2026-12-20");
    expect(vencimientoSegun("2026-11-20", null)).toBe("2026-11-20");
  });
  it("el saldo descuenta los abonos no anulados", () => {
    expect(saldoFactura({ total: 1_000_000, estado: "pendiente", pagos: [{ valor: 300_000 }, { valor: 200_000, anulado: true }] })).toBe(700_000);
    expect(saldoFactura({ total: 1_000_000, estado: "pagado", pagos: [] })).toBe(0); // pagada antes de CXP
    expect(saldoFactura({ total: 1_000_000, estado: "anulado", pagos: [] })).toBe(0);
  });
  it("clasifica por tramo de vencimiento y suma saldos", () => {
    expect(tramo("2026-11-29", HOY)).toBe("vencida");
    expect(tramo(HOY, HOY)).toBe("hoy");
    expect(tramo("2026-12-07", HOY)).toBe("semana");
    expect(tramo("2026-12-15", HOY)).toBe("quincena");
    expect(tramo("2026-12-16", HOY)).toBe("despues");
    const r = resumenVencimientos([{ vence: "2026-11-01", saldo: 100 }, { vence: "2026-11-02", saldo: 50 }, { vence: "2026-11-03", saldo: 0 }], HOY);
    expect(r.vencida).toEqual({ n: 2, total: 150 });
  });
  it("un pago no puede pasar del saldo ni ser de fecha futura", () => {
    const p = { gastoId: "g", cuentaId: "c", fecha: HOY, valor: 400_000 };
    expect(validarPago(p, 400_000, HOY, "2026-11-01").ok).toBe(true);
    expect(validarPago(p, 300_000, HOY, "2026-11-01").ok).toBe(false);
    expect(validarPago({ ...p, fecha: "2026-12-01" }, 400_000, HOY, "2026-11-01").ok).toBe(false);
    expect(validarPago(p, 0, HOY, "2026-11-01").ok).toBe(false);
  });
});
