import { describe, expect, it } from "vitest";
import { grupoAppDeCuenta, presupuestoPorGrupoApp } from "../lib/presupuesto/grupos-app";

describe("presupuesto por grupo de la app", () => {
  it("cada cuenta del presupuesto va a su grupo de rubros", () => {
    expect(grupoAppDeCuenta("MANTENIMIENTO GENERAL PARQUE")).toBe("MANTENIMIENTO");
    expect(grupoAppDeCuenta("Comida caballos (heno)")).toBe("GRANJA");
    expect(grupoAppDeCuenta("HERRAJES")).toBe("GRANJA");
    expect(grupoAppDeCuenta("POZAS SEPTICAS")).toBe("MANTENIMIENTO");
    expect(grupoAppDeCuenta("ALIMENTO PERSONAL")).toBe("ALIMENTO PERSONAL");
    expect(grupoAppDeCuenta("INSUMO PISCINA")).toBe("INSUMOS PISCINA");
    expect(grupoAppDeCuenta("RECOLECCION DE BASURA")).toBe("SERVICIOS PUBLICOS");
    expect(grupoAppDeCuenta("Energía eléctrica sede 2")).toBe("SERVICIOS PUBLICOS"); // cuenta nueva, por palabra
    expect(grupoAppDeCuenta("XYZ")).toBeNull();
  });

  it("suma por id de grupo, aunque el grupo lleve tildes, y separa lo que no encuentra grupo", () => {
    const grupos = [{ id: "m", nombre: "MANTENIMIENTO" }, { id: "n", nombre: "NÓMINA Y PRESTACIONES" }];
    const r = presupuestoPorGrupoApp([
      { cuenta: "MANTENIMIENTO GENERAL PARQUE", valor: 15_000_000 },
      { cuenta: "NOMINA", valor: 100 }, { cuenta: "PERSONAL EXTRA", valor: 50 },
      { cuenta: "SEGUROS", valor: 8 }, // su grupo no existe en esta lista
      { cuenta: "INSUMO PISCINA", valor: 5 }, { cuenta: "XYZ", valor: 1 },
    ], grupos);
    expect([...r.porGrupo]).toEqual([["m", 15_000_000], ["n", 150]]);
    // Fila propia con el nombre del grupo que le toca (o la cuenta, si no tiene).
    expect(r.sinGrupo).toEqual([{ cuenta: "SEGUROS Y POLIZAS", valor: 8 }, { cuenta: "INSUMOS PISCINA", valor: 5 }, { cuenta: "XYZ", valor: 1 }]);
  });
});
