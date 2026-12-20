import { describe, expect, it } from "vitest";
import { consumoDiario } from "@/lib/animales/consumo-diario";

const alfalfa = { id: "a", nombre: "ALFALFA", unidad_medida: "bulto", equivalencia_g: 25000, costo_unitario: 100000, consumo_en_unidad_compra: false, existencia_base: 100000 };

describe("consumo diario por animal", () => {
  it("da kilos, bultos y pesos por día y mes, con subtotal y autonomía", () => {
    const d = consumoDiario([
      { destino: "XIANA", categoria: "EQUINOS", cabezas: 1, alimento: alfalfa, diarioBase: 4000, suplemento: false },
      { destino: "LUNA", categoria: "EQUINOS", cabezas: 1, alimento: alfalfa, diarioBase: 1000, suplemento: false },
      { destino: "SIN COMER", categoria: "EQUINOS", cabezas: 0, alimento: alfalfa, diarioBase: 0, suplemento: false },
    ]);
    const a = d.alimentos[0];
    expect(a.lineas.map((l) => l.destino)).toEqual(["XIANA", "LUNA"]);
    expect(a.lineas[0]).toMatchObject({ pesoDia: 4, compraDia: 0.16, costoDia: 16000, costoMes: 480000 });
    expect(a).toMatchObject({ pesoDia: 5, compraDia: 0.2, costoDia: 20000, existencia: 4, autonomia: 20 });
    expect(d.costoMes).toBe(600000);
  });
});
