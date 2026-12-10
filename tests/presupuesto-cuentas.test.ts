import { describe, expect, it } from "vitest";
import { cuentaDeRubro, presupuestoPorCuenta } from "../lib/presupuesto/cuentas-app";

const CUENTAS = ["NOMINA", "NOMINA - OTROS", "PERSONAL EXTRA", "ENERGIA", "ENERGIA SOLAR", "MANTENIMIENTO GENERAL PARQUE", "HERRAJES",
  "COMIDA ANIMALES GRANJA", "COMIDA CABALLOS (HENO)", "COMIDA CABALLOS CONCENTRADO", "OTROS GASTOS", "ALIMENTO PERSONAL", "COMBUSTIBLE", "TRANSPORTE VARIOS"];
const set = new Set(CUENTAS);

describe("presupuesto por cuenta", () => {
  it("cada rubro de la app va a su cuenta del presupuesto", () => {
    expect(cuentaDeRubro(["MANTENIMIENTO", "KARTS Y MOTOS"], set)).toBe("MANTENIMIENTO GENERAL PARQUE");
    expect(cuentaDeRubro(["NÓMINA Y PRESTACIONES", "PERSONAL EXTRA"], set)).toBe("PERSONAL EXTRA"); // mismo nombre
    expect(cuentaDeRubro(["NÓMINA Y PRESTACIONES", "AFILIACIONES", "ARL"], set)).toBe("NOMINA - OTROS");
    expect(cuentaDeRubro(["INSUMOS Y SUMINISTROS", "CAFETERÍA"], set)).toBe("ALIMENTO PERSONAL");
    expect(cuentaDeRubro(["GRANJA", "HERRAJES"], set)).toBe("HERRAJES"); // rubro nuevo con el nombre de la cuenta
    expect(cuentaDeRubro(["ACTIVIDADES Y SHOWS"], set)).toBeNull();
    expect(cuentaDeRubro(["INSUMOS Y SUMINISTROS", "INSUMOS PISCINA"], new Set(["INSUMO PISCINA"]))).toBe("INSUMO PISCINA");
  });

  it("una fila por cuenta, juntas las que la app no separa, y al final lo que no está presupuestado", () => {
    const f = presupuestoPorCuenta(
      [{ cuenta: "ENERGIA", valor: 30 }, { cuenta: "ENERGIA SOLAR", valor: 16 }, { cuenta: "MANTENIMIENTO GENERAL PARQUE", valor: 15 }, { cuenta: "HERRAJES", valor: 3 }],
      [
        { ruta: ["SERVICIOS PÚBLICOS", "ENERGÍA"], valor: 5 },
        { ruta: ["MANTENIMIENTO", "GENERAL"], valor: 4 }, { ruta: ["MANTENIMIENTO", "EQUIPOS"], valor: 2 },
        { ruta: ["ACTIVIDADES Y SHOWS"], valor: 7 },
      ],
    );
    expect(f.map((x) => [x.cuenta, x.presupuesto, x.ejecutado, x.sinPresupuesto])).toEqual([
      ["ENERGIA + ENERGIA SOLAR", 46, 5, false],
      ["MANTENIMIENTO GENERAL PARQUE", 15, 6, false],
      ["HERRAJES", 3, 0, false],
      ["ACTIVIDADES Y SHOWS", 0, 7, true],
    ]);
    expect(f[1].rubros).toEqual(["MANTENIMIENTO › GENERAL", "MANTENIMIENTO › EQUIPOS"]);
  });
});
