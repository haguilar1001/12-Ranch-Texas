import { describe, expect, it } from "vitest";
import { semanasDelMes, semanasProyeccion, agrupar, totalPorSemana, proyectar, acumulado } from "../lib/flujo/flujo";

describe("flujo de caja", () => {
  it("parte el mes en semanas de lunes a domingo, recortadas al mes", () => {
    const s = semanasDelMes("2026-11"); // 1-nov es domingo
    expect(s[0]).toEqual({ desde: "2026-11-01", hasta: "2026-11-01", label: "26/11/01" });
    expect(s[1]).toMatchObject({ desde: "2026-11-02", hasta: "2026-11-08" });
    expect(s.at(-1)).toMatchObject({ desde: "2026-11-30", hasta: "2026-11-30" });
    expect(s).toHaveLength(6);
  });
  it("agrupa por concepto y semana, y suma por semana", () => {
    const s = semanasDelMes("2026-11");
    const f = agrupar([
      { fecha: "2026-11-03", concepto: "Efectivo", valor: 100 }, { fecha: "2026-11-04", concepto: "Efectivo", valor: 50 },
      { fecha: "2026-11-10", concepto: "Tarjeta", valor: 400 }, { fecha: "2026-12-01", concepto: "Efectivo", valor: 999 },
    ], s);
    expect(f[0]).toEqual({ concepto: "Tarjeta", valores: [0, 0, 400, 0, 0, 0], total: 400 });
    expect(f[1].total).toBe(150);
    expect(totalPorSemana(f, s.length)).toEqual([0, 150, 400, 0, 0, 0]);
  });
  it("la proyección pone lo vencido en la primera semana", () => {
    const s = semanasProyeccion("2026-11-30", 3); // lunes
    expect(s[0]).toMatchObject({ desde: "2026-11-30", hasta: "2026-12-06", label: "Esta semana" });
    const p = proyectar([{ fecha: "2026-11-10", concepto: "Cartera", valor: 70 }, { fecha: "2026-12-08", concepto: "Cartera", valor: 30 }], s);
    expect(p.find((x) => x.concepto === "Cartera (vencido)")?.valores).toEqual([70, 0, 0]);
    expect(p.find((x) => x.concepto === "Cartera")?.valores).toEqual([0, 30, 0]);
    expect(acumulado(100, [50, -200, 30])).toEqual([150, -50, -20]);
  });
});
