import { describe, expect, it } from "vitest";
import { armarDespacho, textoDespacho, type RacionDespacho } from "@/lib/animales/despacho";

const podium = { id: "p", nombre: "PODIUM", unidad_medida: "bulto", equivalencia_g: 40000, costo_unitario: 90000, consumo_en_unidad_compra: false };
const heno = { id: "h", nombre: "HENO", unidad_medida: "paca", equivalencia_g: 15000, costo_unitario: 17000, consumo_en_unidad_compra: true };
const base = { cabezas: 1, unidad: "g", modo: "individual", frecuencia: "diaria", horario: null, franjas: [], suplemento: false, creado_en: new Date("2026-12-01T12:00:00Z") };
const r = (id: string, destino: string, alimento: any, cantidad: number, extra: Partial<RacionDespacho> = {}) =>
  ({ ...base, id, destino, categoria: "EQUINOS", alimento, cantidad, existencia: 100000, ...extra }) as unknown as RacionDespacho;

describe("despacho del día", () => {
  it("suma por alimento y por categoría en cada turno", () => {
    const d = armarDespacho([r("1", "XIANA", podium, 3000, { franjas: ["07:00", "12:00", "16:00"] }), r("2", "LUNA", podium, 3000, { franjas: ["07:00", "12:00", "16:00"] })], "2026-12-21");
    expect(d.alimentos).toHaveLength(1);
    expect(d.alimentos[0].total).toBe(6000);
    expect(d.alimentos[0].porTurno["07:00"]).toBe(2000);
    expect(d.turnos[0].lineas).toEqual([expect.objectContaining({ categoria: "EQUINOS", destinos: 2, base: 2000 })]);
  });
  it("marca lo que no alcanza en bodega", () => {
    const d = armarDespacho([r("1", "XIANA", podium, 3000, { franjas: ["07:00"], existencia: 1000 })], "2026-12-21");
    expect(d.alimentos[0].falta).toBe(true);
  });
  it("no cuenta un suplemento creado después del turno el mismo día", () => {
    const d = armarDespacho([r("1", "XIANA", podium, 3000, { franjas: ["07:00", "16:00"], suplemento: true, creado_en: new Date("2026-12-21T15:00:00Z") })], "2026-12-21");
    expect(d.alimentos[0].porTurno["07:00"]).toBe(0);
    expect(d.alimentos[0].porTurno["16:00"]).toBe(1500);
  });
  it("muestra kilos con un decimal y el heno en pacas", () => {
    expect(textoDespacho(45328, podium as any)).toBe("45,3 kg");
    expect(textoDespacho(0, podium as any)).toBe("—");
    expect(textoDespacho(697500, heno as any)).toMatch(/46,5 pacas/);
  });
});

import { diaEntrega, textoEntrega } from "@/lib/animales/despacho";
describe("hoja del jornalero", () => {
  it("dice el día corto y las cantidades en gramos", () => {
    expect(diaEntrega("2026-12-20")).toBe("Diciembre 20");
    expect(textoEntrega(23000, { unidad_medida: "bulto", equivalencia_g: 25000, costo_unitario: 1, consumo_en_unidad_compra: false } as any)).toBe("23.000 g");
    expect(textoEntrega(697500, { unidad_medida: "paca", equivalencia_g: 15000, costo_unitario: 1, consumo_en_unidad_compra: true } as any)).toMatch(/46,5 pacas/);
  });
});
