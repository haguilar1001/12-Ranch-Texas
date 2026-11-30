import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ prisma: {} }));
const { sumarPorMes, SUMA_AL_PARQUE, GRANJA_APARTE } = await import("@/lib/reportes/ventas-otras");

describe("ventas fuera de taquilla en el ingreso del parque", () => {
  it("suma por mes solo del año pedido", () => {
    const d = (t: string) => new Date(`${t}T00:00:00Z`);
    const m = sumarPorMes([
      { fecha: d("2026-11-03"), valor: 30_000_000 },
      { fecha: d("2026-11-20"), valor: 6_000_000 },
      { fecha: d("2026-10-31"), valor: 1_000 },
      { fecha: d("2025-11-01"), valor: 9 },
    ], 2026);
    expect(m[10]).toBe(36_000_000);
    expect(m[9]).toBe(1_000);
    expect(m.reduce((a, b) => a + b, 0)).toBe(36_001_000);
  });
  it("regla única: la granja digitada en la app va aparte; la del Excel histórico suma", () => {
    // Lo que suma: toda línea que no sea GRANJA, o GRANJA que vino del Excel (tiene clave de carga).
    expect(SUMA_AL_PARQUE).toEqual({ OR: [{ linea: { not: "GRANJA" } }, { movimiento_granja: { is: { clave_carga: { not: null } } } }] });
    // Lo aparte es exactamente el complemento dentro de GRANJA.
    expect(GRANJA_APARTE).toEqual({ linea: "GRANJA", NOT: { movimiento_granja: { is: { clave_carga: { not: null } } } } });
  });
});
