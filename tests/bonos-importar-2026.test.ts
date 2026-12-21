import { describe, expect, it } from "vitest";
import {
  calcularSaldos, clavePaquete, empresaCoincide, lotesConSaldo, normalizarEmpresa, serialAFecha, tipoClienteSugerido,
  type FilaRedencion, type FilaVenta,
} from "@/lib/bonos/importar-2026";

const venta = (p: Partial<FilaVenta> & Pick<FilaVenta, "lote" | "paquete" | "cantidad">): FilaVenta => ({
  fila: 3, empresa: "COMFAMILIAR", paqueteExcel: p.paquete, fecha: "2026-03-01", parque: 55_000 * p.cantidad, restaurante: 33_000 * p.cantidad,
  vence: "2026-12-31", beneficiario: null, ...p,
});
const red = (lote: number, paquete: string, cantidad: number, empresa = "COMFAMILIAR"): FilaRedencion => ({ fila: 3, empresa, paquete, lote, fecha: "2026-06-01", cantidad });

describe("normalización del Excel de bonos 2026", () => {
  it("CONFAMILIAR y COMFAMILIAR son la misma empresa", () => {
    expect(normalizarEmpresa(" confamiliar ")).toBe("COMFAMILIAR");
    expect(normalizarEmpresa("COMFAMILIAR")).toBe("COMFAMILIAR");
  });
  it("paquetes: Ñ rota, tildes, espacios y CORTESIAS", () => {
    expect(clavePaquete("OPCION 4 NI\uFFFDOS ")).toBe("OPCION 4 NINOS");
    expect(clavePaquete("OPCION 4 NIÑOS")).toBe("OPCION 4 NINOS");
    expect(clavePaquete("ENTRADA  NIÑO ")).toBe("ENTRADA NINO");
    expect(clavePaquete("Cortesias")).toBe("CORTESIA");
  });
  it("empresa del Excel contra el nombre en la app: palabra completa, sin tildes", () => {
    expect(empresaCoincide("CONFAMILIAR", "Caja de Compensación Comfamiliar Atlántico")).toBe(true);
    expect(empresaCoincide("DIAN", "DIAN")).toBe(true);
    expect(empresaCoincide("DIAN", "DIANA PÉREZ")).toBe(false);
  });
  it("tipo sugerido: cajas de compensación aparte", () => {
    expect(tipoClienteSugerido("CONFAMILIAR")).toBe("caja_compensacion");
    expect(tipoClienteSugerido("CAJACOPI")).toBe("caja_compensacion");
    expect(tipoClienteSugerido("FINCOMERCIO")).toBe("empresa");
  });
  it("serial de Excel con fracción de hora → día", () => {
    expect(serialAFecha(46036.2085)).toBe("2026-01-14");
    expect(serialAFecha(null)).toBeNull();
  });
});

describe("saldo pendiente por lote y paquete", () => {
  it("saldo = entregado − redimido, suma varias filas del mismo lote y toma la fecha más temprana", () => {
    const r = calcularSaldos(
      [venta({ lote: 3, paquete: "OPCION 1 ADULTO", cantidad: 162, fecha: "2026-04-06" }), venta({ lote: 3, paquete: "OPCION 1 ADULTO", cantidad: 6, fecha: "2026-06-17" })],
      [red(3, "OPCION 1 ADULTO", 100), red(3, "OPCION 1 ADULTO", 35)],
    );
    expect(r.lotes[0]).toMatchObject({ lote: 3, empresa: "COMFAMILIAR", fechaEntrega: "2026-04-06", vence: "2026-12-31" });
    expect(r.lotes[0].lineas[0]).toMatchObject({ entregado: 168, redimido: 135, saldo: 33, valorParque: 55_000, valorRestaurante: 33_000 });
    expect(r.totales).toMatchObject({ pendiente: 33, parque: 33 * 55_000 });
  });

  it("redimido de más queda en 0 (no negativo) y se avisa", () => {
    const r = calcularSaldos([venta({ lote: 109, paquete: "OPCION 4 NINOS", cantidad: 11 })], [red(109, "OPCION 4 NINOS", 53)]);
    expect(r.lotes[0].lineas[0]).toMatchObject({ saldo: 0, exceso: 42 });
    expect(r.totales.pendiente).toBe(0);
    expect(lotesConSaldo(r.lotes)).toHaveLength(0);
    expect(r.avisos.join(" ")).toMatch(/redimidos de más/);
  });

  it("lote 5: lo redimido como OPCION 1 / OPCION 4 cuenta contra REDENCIONES EVENTOS", () => {
    const r = calcularSaldos(
      [venta({ lote: 5, paquete: "REDENCIONES EVENTOS", cantidad: 105, parque: 0, restaurante: 0, beneficiario: "ITALCOL" })],
      [red(5, "OPCION 1 ADULTO", 60, "REDENCIONES EVENTOS"), red(5, "OPCION 4 NINOS", 40, "REDENCIONES EVENTOS"), red(5, "REDENCIONES EVENTOS", 4)],
    );
    expect(r.lotes[0].lineas).toHaveLength(1);
    expect(r.lotes[0].lineas[0]).toMatchObject({ paquete: "REDENCIONES EVENTOS", redimido: 104, saldo: 1, descripcion: "ITALCOL" });
    expect(r.ignoradas).toHaveLength(0);
  });

  it("redenciones contra lotes o paquetes sin entrega se ignoran y se informan", () => {
    const r = calcularSaldos([venta({ lote: 1, paquete: "OPCION 1 ADULTO", cantidad: 40 })], [red(24, "OPCION 1 ADULTO", 908), red(1, "OPCION 4 NINOS", 22), red(1, "OPCION 1 ADULTO", 34)]);
    expect(r.lotes[0].lineas[0].saldo).toBe(6);
    expect(r.ignoradas).toEqual([
      { lote: 1, paquete: "OPCION 4 NINOS", cantidad: 22, motivo: "el lote existe pero sin entrega de ese paquete" },
      { lote: 24, paquete: "OPCION 1 ADULTO", cantidad: 908, motivo: "lote sin entrega en VentaBonos" },
    ]);
  });

  it("precio unitario de la fila más reciente si cambian; el dueño del lote es el de VentaBonos", () => {
    const r = calcularSaldos(
      [venta({ lote: 7, paquete: "OPCION 1 ADULTO", cantidad: 10, fecha: "2026-02-01", parque: 500_000, restaurante: 300_000 }), venta({ lote: 7, paquete: "OPCION 1 ADULTO", cantidad: 10, fecha: "2026-05-01" })],
      [red(7, "OPCION 1 ADULTO", 5, "RANCH")],
    );
    expect(r.lotes[0].lineas[0]).toMatchObject({ saldo: 15, valorParque: 55_000, valorRestaurante: 33_000 });
    expect(r.lotes[0].empresa).toBe("COMFAMILIAR");
    expect(r.avisos.join(" ")).toMatch(/precios distintos/);
    expect(r.avisos.join(" ")).toMatch(/a nombre de RANCH/);
  });

  it("entregas de otro año no se cargan", () => {
    const r = calcularSaldos([venta({ lote: 9, paquete: "OPCION 1 ADULTO", cantidad: 10, fecha: "2025-12-30" })], []);
    expect(r.lotes).toHaveLength(0);
    expect(r.avisos[0]).toMatch(/fuera de 2026/);
  });
});
