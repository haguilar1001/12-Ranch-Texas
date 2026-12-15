import { describe, expect, it } from "vitest";
import { consumoMensual, type RacionConsumo } from "@/lib/animales/consumo-mensual";

const podium = { nombre: "PODIUM", unidad_medida: "bulto", equivalencia_g: 40000, costo_unitario: 100000 };
const heno = { nombre: "HENO", unidad_medida: "paca", equivalencia_g: 15000, costo_unitario: 30000, consumo_en_unidad_compra: true };
const r = (categoria: string, grupo: string | null, alimentoId: string, alimento: RacionConsumo["alimento"], diarioBase: number, costoMes: number): RacionConsumo =>
  ({ categoria, grupo, alimentoId, alimento, diarioBase, costoMes });

const items = [
  r("EQUINOS", "ARAMIS", "p", podium, 1000, 75000),
  r("EQUINOS", "BLACKY", "p", podium, 1000, 75000),
  r("EQUINOS", null, "h", heno, 15000, 900000),
  r("GALLINAS", "PONEDORAS", "p", podium, 2000, 150000),
];

describe("consumo mensual por grupo", () => {
  it("por categoría suma los animales de la misma categoría", () => {
    const d = consumoMensual(items, "categoria");
    expect(d.grupos.map((g) => g.nombre)).toEqual(["EQUINOS", "GALLINAS"]);
    const eq = d.grupos[0];
    const p = eq.lineas.find((l) => l.alimentoId === "p")!;
    expect(p.mesBase).toBe(60000);
    expect(p.mesCompra).toBe(1.5);
    expect(p.mesPeso).toBe(60);
    expect(eq.costoMes).toBe(1050000);
    expect(eq.lineas.find((l) => l.alimentoId === "h")!.mesCompra).toBe(30);
  });

  it("por animal o grupo separa cada uno y deja aparte lo de toda la categoría", () => {
    const d = consumoMensual(items, "grupo");
    expect(d.grupos.map((g) => g.nombre)).toEqual(["ARAMIS", "BLACKY", "EQUINOS (toda la categoría)", "PONEDORAS"]);
  });

  it("el total por alimento cuadra con la suma de los grupos", () => {
    const d = consumoMensual(items, "categoria");
    expect(d.porAlimento.find((l) => l.alimentoId === "p")!.mesCompra).toBe(3);
    expect(d.costoMes).toBe(d.grupos.reduce((t, g) => t + g.costoMes, 0));
    expect(d.costoMes).toBe(1200000);
  });
});
