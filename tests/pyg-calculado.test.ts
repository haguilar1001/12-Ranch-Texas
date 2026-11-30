import { describe, expect, it } from "vitest";
import { armarPyg } from "@/lib/pyg/calculado";

const m = (...v: number[]) => [...v, ...new Array(12 - v.length).fill(0)];

describe("estado de resultados calculado", () => {
  const p = armarPyg(
    { ENTRADAS: m(100, 200), ARRIENDOS: m(35, 35), CHUCHERIAS: m() },
    m(0, 5),
    [
      { grupo: "MANTENIMIENTO", ruta: "MANTENIMIENTO › EQUIPOS", mes: 1, valor: 20 },
      { grupo: "MANTENIMIENTO", ruta: "MANTENIMIENTO › PISCINAS", mes: 2, valor: 10 },
      { grupo: "NÓMINA Y PRESTACIONES", ruta: "NÓMINA Y PRESTACIONES › SALARIOS", mes: 2, valor: 80 },
    ],
  );
  it("ingresos por línea sin las vacías, menos devoluciones", () => {
    expect(p.ingresos.map((l) => [l.nombre, l.total])).toEqual([["ENTRADAS", 300], ["ARRIENDOS", 70]]);
    expect(p.devoluciones?.meses.slice(0, 2)).toEqual([0, -5]);
    expect(p.totalIngresos.meses.slice(0, 2)).toEqual([135, 230]);
  });
  it("egresos por grupo con su detalle por rubro", () => {
    expect(p.egresos.map((l) => [l.nombre, l.total])).toEqual([["NÓMINA Y PRESTACIONES", 80], ["MANTENIMIENTO", 30]]);
    expect(p.egresos[1].detalle?.map((d) => [d.nombre, d.total])).toEqual([["EQUIPOS", 20], ["PISCINAS", 10]]);
    expect(p.totalEgresos.meses.slice(0, 2)).toEqual([20, 90]);
  });
  it("utilidad y margen", () => {
    expect(p.utilidad.meses.slice(0, 2)).toEqual([115, 140]);
    expect(p.utilidad.total).toBe(255);
    expect(p.margen[0]).toBeCloseTo(115 / 135);
    expect(p.margen[5]).toBeNull();
  });
});
