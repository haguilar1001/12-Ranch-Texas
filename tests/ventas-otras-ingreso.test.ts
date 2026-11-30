import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ prisma: {} }));
const { sumarPorMes } = await import("@/lib/reportes/ventas-otras");

describe("ventas fuera de taquilla en el ingreso del parque", () => {
  it("suma por mes sin la línea GRANJA y solo del año pedido", () => {
    const d = (t: string) => new Date(`${t}T00:00:00Z`);
    const m = sumarPorMes([
      { fecha: d("2026-11-03"), linea: "ARRIENDOS", valor: 30_000_000 },
      { fecha: d("2026-11-20"), linea: "CHUCHERIAS", valor: 6_000_000 },
      { fecha: d("2026-11-22"), linea: "GRANJA", valor: 140_000 },
      { fecha: d("2026-10-31"), linea: "ARRIENDOS", valor: 1_000 },
      { fecha: d("2025-11-01"), linea: "ARRIENDOS", valor: 9 },
    ], 2026);
    expect(m[10]).toBe(36_000_000);
    expect(m[9]).toBe(1_000);
    expect(m.reduce((a, b) => a + b, 0)).toBe(36_001_000);
  });
});
