import { describe, expect, it } from "vitest";
import {
  saldoCuenta, extracto, validarMovimiento, validarTraslado, validarCuenta, recepcionVenta, ventasPorRecibir, claveVenta,
} from "../lib/tesoreria/tesoreria";

const HOY = "2026-11-30";

describe("saldo de una cuenta", () => {
  const movs = [
    { tipo: "ingreso" as const, valor: 500_000, fecha: "2026-11-10" },
    { tipo: "egreso" as const, valor: 120_000, fecha: "2026-11-12" },
    { tipo: "egreso" as const, valor: 999_000, fecha: "2026-11-13", anulado: true },
    { tipo: "ingreso" as const, valor: 50_000, fecha: "2026-10-30" }, // antes de la fecha inicial: no cuenta
  ];
  it("suma ingresos, resta egresos y no cuenta anulados ni lo anterior al saldo inicial", () => {
    expect(saldoCuenta(1_000_000, "2026-11-01", movs)).toBe(1_380_000);
  });
  it("calcula el saldo a una fecha", () => {
    expect(saldoCuenta(1_000_000, "2026-11-01", movs, "2026-11-11")).toBe(1_500_000);
  });
  it("el extracto lleva el saldo corrido y deja igual el saldo en un anulado", () => {
    const e = extracto(1_000_000, movs.slice(0, 3));
    expect(e.map((m) => m.saldo)).toEqual([1_500_000, 1_380_000, 1_380_000]);
  });
});

describe("validaciones", () => {
  const base = { cuentaId: "c1", tipo: "egreso" as const, categoria: "comision_bancaria" as const, fecha: "2026-11-20", valor: 80_000, concepto: "  comisión datáfono " };
  it("acepta un movimiento correcto y limpia el concepto", () => {
    const r = validarMovimiento(base, HOY, "2026-11-01");
    expect(r.ok && r.datos.concepto).toBe("comisión datáfono");
    // Un gasto no se escribe a mano en tesorería: va por Egresos para que lleve rubro.
    expect(validarMovimiento({ ...base, categoria: "gasto" }, HOY, "2026-11-01").ok).toBe(false);
  });
  it("rechaza fecha futura, anterior al saldo inicial, valor cero y categoría de la app", () => {
    expect(validarMovimiento({ ...base, fecha: "2026-12-01" }, HOY, "2026-11-01").ok).toBe(false);
    expect(validarMovimiento({ ...base, fecha: "2026-10-31" }, HOY, "2026-11-01").ok).toBe(false);
    expect(validarMovimiento({ ...base, valor: 0 }, HOY, "2026-11-01").ok).toBe(false);
    expect(validarMovimiento({ ...base, categoria: "recaudo_taquilla" }, HOY, "2026-11-01").ok).toBe(false);
  });
  it("un traslado necesita dos cuentas distintas", () => {
    const t = { origenId: "a", destinoId: "a", fecha: "2026-11-20", valor: 1000, concepto: "" };
    expect(validarTraslado(t, HOY, { origen: "2026-11-01", destino: "2026-11-01" }).ok).toBe(false);
    const ok = validarTraslado({ ...t, destinoId: "b" }, HOY, { origen: "2026-11-01", destino: "2026-11-01" });
    expect(ok.ok && ok.datos.concepto).toBe("TRASLADO ENTRE CUENTAS");
  });
  it("cuenta: el banco pide entidad y la caja menor su fondo fijo", () => {
    const c = { nombre: "Cuenta corriente", tipo: "banco" as const, saldoInicial: 0, fechaInicial: "2026-11-01" };
    expect(validarCuenta(c, HOY).ok).toBe(false);
    expect(validarCuenta({ ...c, entidad: "BANCOLOMBIA" }, HOY).ok).toBe(true);
    expect(validarCuenta({ ...c, tipo: "caja_menor", nombre: "Caja menor" }, HOY).ok).toBe(false);
    expect(validarCuenta({ ...c, tipo: "caja_menor", nombre: "Caja menor", fondoFijo: 500_000 }, HOY).ok).toBe(true);
  });
});

describe("ventas electrónicas por recibir", () => {
  it("agrupa por medio y día y quita lo ya recibido", () => {
    const pagos = [
      { medioId: "td", dia: "2026-11-28", monto: 60_000 },
      { medioId: "td", dia: "2026-11-28", monto: 120_000 },
      { medioId: "nq", dia: "2026-11-28", monto: 60_000 },
      { medioId: "td", dia: "2026-11-29", monto: 60_000 },
    ];
    const r = ventasPorRecibir(pagos, new Set([claveVenta("td", "2026-11-29")]));
    expect(r).toEqual([
      { medioId: "nq", dia: "2026-11-28", vendido: 60_000, n: 1 },
      { medioId: "td", dia: "2026-11-28", vendido: 180_000, n: 2 },
    ]);
  });
  it("la diferencia entre lo vendido y lo que llegó es comisión", () => {
    const r = recepcionVenta(180_000, 175_000);
    expect(r.ok && r.datos).toEqual({ ingreso: 180_000, comision: 5_000 });
    expect(recepcionVenta(180_000, 190_000).ok).toBe(false);
  });
});
