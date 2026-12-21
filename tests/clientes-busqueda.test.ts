import { describe, it, expect } from "vitest";
import {
  CON_TILDE, SIN_TILDE, campoAlElegir, enmascararCelular, enmascararDocumento, normalizarBusqueda, palabrasBusqueda,
} from "../lib/clientes/busqueda";

describe("búsqueda de compradores por nombre", () => {
  it("iguala tildes, Ñ y mayúsculas", () => {
    expect(normalizarBusqueda("Héctor Núñez")).toBe("HECTOR NUNEZ");
  });

  it("la tabla de translate de SQL coincide con la normalización de JavaScript", () => {
    expect(CON_TILDE.length).toBe(SIN_TILDE.length);
    expect(normalizarBusqueda(CON_TILDE)).toBe(SIN_TILDE);
  });

  it("parte en palabras, sin repetidas", () => {
    expect(palabrasBusqueda("  hector   agui ")).toEqual(["HECTOR", "AGUI"]);
    expect(palabrasBusqueda("ana ana")).toEqual(["ANA"]);
  });

  it("no busca con menos de 3 letras", () => {
    expect(palabrasBusqueda("he")).toEqual([]);
    expect(palabrasBusqueda("   ")).toEqual([]);
  });

  it("recorta lo demasiado largo", () => {
    expect(palabrasBusqueda("a".repeat(200))[0]).toHaveLength(60);
  });
});

describe("datos enmascarados en la lista", () => {
  it("celular: primeros 3 y últimos 4", () => {
    expect(enmascararCelular("3001234567")).toBe("300 ••• 4567");
  });

  it("documento: últimos 4, y nada si es muy corto", () => {
    expect(enmascararDocumento("1045678901")).toBe("••• 8901");
    expect(enmascararDocumento("1234")).toBe("•••");
  });
});

describe("campos al elegir un cliente", () => {
  it("la ficha manda sobre lo digitado", () => {
    expect(campoAlElegir("111", "222", undefined)).toBe("222");
  });

  it("conserva lo digitado si la ficha no trae el dato", () => {
    expect(campoAlElegir("111", null, undefined)).toBe("111");
  });

  it("no deja pegado el dato que puso otro cliente", () => {
    expect(campoAlElegir("111", null, "111")).toBe("");
    expect(campoAlElegir("333", null, "111")).toBe("333");
  });
});
