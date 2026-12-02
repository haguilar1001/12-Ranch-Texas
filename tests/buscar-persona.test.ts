import { describe, expect, it } from "vitest";
import { personaExacta, personasParecidas } from "../lib/extras/buscar";

const ps = [
  { id: "1", nombre: "MARIANA ISABELA ROA SUAREZ", documento: "1043000111" },
  { id: "2", nombre: "VIVIANA ISABEL ROA STAND", documento: null },
  { id: "3", nombre: "JOSÉ LUIS GONZALEZ MONTES", documento: "72000222" },
  { id: "4", nombre: "MILEIDY RADA", documento: null },
];

describe("buscar persona de extras", () => {
  it("encuentra la exacta por nombre, etiqueta, tildes o cédula", () => {
    expect(personaExacta("mariana isabela roa suarez", ps)?.id).toBe("1");
    expect(personaExacta("MARIANA ISABELA ROA SUAREZ · 1043000111", ps)?.id).toBe("1");
    expect(personaExacta("jose luis gonzalez  montes", ps)?.id).toBe("3");
    expect(personaExacta("1.043.000.111", ps)?.id).toBe("1");
    expect(personaExacta("MARIANA ISABEL ROA SUAREZ", ps)).toBeUndefined();
  });

  it("sugiere la parecida cuando hay un error pequeño", () => {
    expect(personasParecidas("MARIANA ISABEL ROA SUAREZ", ps)[0].id).toBe("1");
    expect(personasParecidas("mileidi rada", ps).map((p) => p.id)).toEqual(["4"]);
    expect(personasParecidas("PEDRO PÉREZ", ps)).toEqual([]);
  });
});
