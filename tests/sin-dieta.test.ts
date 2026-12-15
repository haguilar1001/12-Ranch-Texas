import { describe, expect, it } from "vitest";
import { calcularSinDieta, type AnimalParaDieta } from "@/lib/animales/sin-dieta";

const a = (id: string, extra: Partial<AnimalParaDieta> = {}): AnimalParaDieta =>
  ({ id, nombre: id.toUpperCase(), categoria_id: "eq", categoria: "EQUINOS", cantidad: 1, estado: "activo", recintoTipo: null, ...extra });

describe("animales sin dieta", () => {
  it("alerta al animal sin ración y no al que tiene", () => {
    const r = calcularSinDieta([a("belen"), a("aramis")], [{ animal_id: "aramis", categoria_animal_id: null, cantidad: 2000 }]);
    expect(r.map((x) => x.id)).toEqual(["belen"]);
  });
  it("una ración en 0 no cuenta como dieta", () => {
    expect(calcularSinDieta([a("amadeus")], [{ animal_id: "amadeus", categoria_animal_id: null, cantidad: 0 }])).toHaveLength(1);
  });
  it("la ración de toda la categoría cubre a sus animales", () => {
    expect(calcularSinDieta([a("gallinas", { categoria_id: "av" })], [{ animal_id: null, categoria_animal_id: "av", cantidad: 100 }])).toHaveLength(0);
  });
  it("no alerta grupos en 0, fallecidos ni recintos externos", () => {
    expect(calcularSinDieta([a("x", { cantidad: 0 }), a("y", { estado: "fallecido" }), a("z", { recintoTipo: "externo" })], [])).toHaveLength(0);
  });
});
