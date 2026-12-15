import { describe, expect, it } from "vitest";
import { franjasDeRacion, teoricoEnFranja, resolverReal, claveRegistro, type RacionPlanilla } from "../lib/animales/planilla";
import { franjasEfectivas, franjasValidas, textoTurnos } from "../lib/animales/auto-alimentacion";
import { estadoDeBloque, repartirProporcional, vaEnBloque, claveBloque } from "../lib/animales/bloques";
import { suplementoAplicaEnTurno } from "../lib/animales/vigencia";
import { estadoEntrega } from "../lib/animales/planilla";
import { margenPlanilla } from "../lib/animales/planilla";

const HENO = { id: "h", nombre: "HENO", unidad_medida: "paca", equivalencia_g: 15_000, costo_unitario: 17_500, consumo_en_unidad_compra: true };
const ALFALFA = { id: "a", nombre: "ALFALFA EN CUBOS", unidad_medida: "bulto", equivalencia_g: 25_000, costo_unitario: 40_000 };

const racion = (x: Partial<RacionPlanilla>): RacionPlanilla => ({
  id: "r", destino: "CABALLO 1", categoria: "EQUINOS", cabezas: 1, cantidad: 15_000, unidad: "g",
  modo: "individual", frecuencia: "diaria", horario: null, alimento: HENO, ...x,
});

describe("turnos por ración", () => {
  it("heno equino 1 paca/día con franjas [16:00]: no sale a las 7 ni a las 12 y a las 16:00 va completo", () => {
    const r = racion({ franjas: ["16:00"] });
    expect(franjasDeRacion(r)).toEqual(["16:00"]);
    expect(teoricoEnFranja(r, "07:00")).toBeNull();
    expect(teoricoEnFranja(r, "12:00")).toBeNull();
    expect(teoricoEnFranja(r, "16:00")).toBe(15_000);
  });
  it("alfalfa sin franjas: tercios en los tres turnos de equinos", () => {
    const r = racion({ alimento: ALFALFA, cantidad: 3000 });
    expect(franjasDeRacion(r)).toEqual(["07:00", "12:00", "16:00"]);
    for (const f of ["07:00", "12:00", "16:00"] as const) expect(teoricoEnFranja(r, f)).toBe(1000);
  });
  it("franjas vacías = las de la categoría; las de otras categorías siguen en 2 turnos", () => {
    expect(franjasEfectivas("EQUINOS", [])).toEqual(["07:00", "12:00", "16:00"]);
    expect(franjasEfectivas("BOVINOS", [])).toEqual(["07:00", "16:00"]);
    expect(franjasEfectivas("BOVINOS", ["16:00", "07:00"])).toEqual(["07:00", "16:00"]);
  });
  it("las franjas inválidas se descartan y no se repiten", () => {
    expect(franjasValidas(["16:00", "99:00", "16:00", "07:00"])).toEqual(["07:00", "16:00"]);
    expect(franjasValidas(undefined)).toEqual([]);
  });
  it("dos turnos propios reparten el día en mitades", () => {
    const r = racion({ cantidad: 3000, alimento: ALFALFA, franjas: ["07:00", "16:00"] });
    expect(teoricoEnFranja(r, "07:00")).toBe(1500);
    expect(teoricoEnFranja(r, "12:00")).toBeNull();
  });
  it("consumo libre va una vez al día en el primero de sus turnos", () => {
    const sal = { ...ALFALFA, nombre: "SAL" };
    expect(franjasDeRacion(racion({ alimento: sal, horario: "CONSUMO LIBRE" }))).toEqual(["07:00"]);
    expect(franjasDeRacion(racion({ alimento: sal, horario: "CONSUMO LIBRE", franjas: ["12:00", "16:00"] }))).toEqual(["12:00"]);
  });
  it("el resumen dice 'solo 4 p. m.'", () => {
    expect(textoTurnos(["16:00"])).toBe("solo 4 p. m.");
    expect(textoTurnos(["07:00", "16:00"])).toBe("7 a. m. y 4 p. m.");
    expect(textoTurnos([])).toBeNull();
  });
  it("la clave de lo registrado y los suplementos siguen funcionando con turnos propios", () => {
    const base = { animal_id: "a1", categoria_animal_id: null, alimento_id: "heno", franja: "16:00", suplemento: false };
    expect(claveRegistro(base)).toBe("a1|heno|16:00|dieta");
    const creado = new Date("2026-12-14T14:00:00Z"); // 9 a. m. Bogotá
    expect(suplementoAplicaEnTurno(creado, "2026-12-14", "16:00")).toBe(true);
  });
});

describe("heno en bloque", () => {
  it("solo la dieta de lo que se consume en unidad de compra va en bloque", () => {
    expect(vaEnBloque({ suplemento: false, alimento: HENO })).toBe(true);
    expect(vaEnBloque({ suplemento: true, alimento: HENO })).toBe(false); // el suplemento de heno es individual
    expect(vaEnBloque({ suplemento: false, alimento: ALFALFA })).toBe(false);
    expect(claveBloque("EQUINOS", "h")).toBe("EQUINOS|h");
  });

  it("57 caballos con 1 paca: 40 pacas reales suman EXACTO 600000 g", () => {
    const pesos = Array(57).fill(15_000);
    const partes = repartirProporcional(40 * 15_000, pesos);
    expect(partes).toHaveLength(57);
    expect(partes.reduce((t, x) => t + x, 0)).toBe(600_000);
    expect(Math.min(...partes)).toBe(10_526);
    expect(partes.slice(0, 56).every((x) => x === 10_526)).toBe(true); // el residuo va a la última
    expect(partes[56]).toBe(10_544);
  });
  it("los minis (0,25 paca por cabeza × 14) reciben en proporción", () => {
    const pesos = [...Array(56).fill(15_000), 14 * 3_750]; // 56 caballos + minis = 52500 g
    const total = 840_000 + 52_500;
    // Lo real es el 80 % del teórico: 714000 g.
    const partes = repartirProporcional(Math.round(total * 0.8), pesos);
    expect(partes.reduce((t, x) => t + x, 0)).toBe(714_000);
    expect(partes[0]).toBe(12_000);
    expect(partes[56]).toBe(42_000);
  });
  it("si lo real es el teórico, cada uno recibe lo suyo", () => {
    expect(repartirProporcional(30_000, [15_000, 3_750 * 4])).toEqual([15_000, 15_000]);
    expect(repartirProporcional(0, [1, 2, 3])).toEqual([0, 0, 0]);
    expect(repartirProporcional(10, [])).toEqual([]);
  });
  it("aceptar lo sugerido del bloque guarda el teórico exacto; el estado de cada parte usa el margen", () => {
    const teorico = 57 * 15_000;
    expect(resolverReal("57", teorico, HENO)).toEqual({ real: teorico, estado: "realizada" });
    const real = resolverReal("40", teorico, HENO)!;
    expect(real.real).toBe(600_000);
    const parte = repartirProporcional(real.real, Array(57).fill(15_000))[0];
    expect(estadoEntrega(parte, 15_000, margenPlanilla(HENO))).toBe("parcial");
    expect(resolverReal("0", teorico, HENO)).toEqual({ real: 0, estado: "omitida" });
  });
  it("estado del bloque ya registrado", () => {
    expect(estadoDeBloque(["realizada", "realizada"])).toBe("realizada");
    expect(estadoDeBloque(["realizada", "parcial"])).toBe("parcial");
    expect(estadoDeBloque(["omitida", "omitida"])).toBe("omitida");
  });
});
