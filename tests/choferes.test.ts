import { describe, expect, it } from "vitest";
import { esChofer } from "../lib/vehiculos/choferes";

describe("quién es chofer", () => {
  const perfil = (opciones: string[], activo = true) => ({ activo, opciones });
  it("el de nivel chofer, o el que tiene «Mis viajes» en su perfil y no aprueba", () => {
    expect(esChofer({ activo: true, rol: "chofer", perfil: null })).toBe(true);
    // Perfil CHOFER al que le subieron el nivel a supervisor: sigue siendo chofer.
    expect(esChofer({ activo: true, rol: "supervisor", perfil: perfil(["/vehiculos/solicitar", "/vehiculos/mis-viajes"]) })).toBe(true);
    expect(esChofer({ activo: true, rol: "administrador", perfil: perfil(["/vehiculos/aprobar", "/vehiculos/mis-viajes"]) })).toBe(false);
    expect(esChofer({ activo: true, rol: "cajero", perfil: perfil(["/taquilla"]) })).toBe(false);
    expect(esChofer({ activo: false, rol: "chofer", perfil: null })).toBe(false);
    expect(esChofer({ activo: true, rol: "supervisor", perfil: perfil(["/vehiculos/mis-viajes"], false) })).toBe(false);
  });
});
