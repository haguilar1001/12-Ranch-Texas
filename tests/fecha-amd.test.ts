import { describe, expect, it } from "vitest";
import { fechaAMD } from "../lib/tiempo";

describe("fechaAMD", () => {
  it("formatea AA/MM/DD en hora de Bogotá", () => {
    expect(fechaAMD("2026-12-10")).toBe("26/12/10");
    expect(fechaAMD(new Date("2026-12-11T03:00:00Z"))).toBe("26/12/10"); // 10 pm del 10 en Bogotá
    expect(fechaAMD("2026-12-08T15:00:00.000Z")).toBe("26/12/08");
    expect(fechaAMD(null)).toBe("—");
  });
});

import { fechaHoraAMD, fechaSemanaAMD, formatearFechaCortaBogota, formatearFechaHoraBogota, formatearFechaHoraCortaBogota } from "../lib/tiempo";

describe("fecha y hora AA/MM/DD", () => {
  const d = new Date("2026-12-10T19:35:00Z"); // 14:35 en Bogotá
  it("fechaHoraAMD", () => {
    expect(fechaHoraAMD(d)).toBe("26/12/10 14:35");
    expect(fechaHoraAMD("2026-12-10")).toBe("26/12/10");
    expect(fechaHoraAMD(new Date("2026-12-11T03:05:00Z"))).toBe("26/12/10 22:05");
    expect(fechaHoraAMD(null)).toBe("—");
  });
  it("fechaSemanaAMD", () => {
    expect(fechaSemanaAMD("2026-12-10")).toBe("jue 26/12/10");
    expect(fechaSemanaAMD(new Date("2026-12-11T03:00:00Z"))).toBe("jue 26/12/10");
    expect(fechaSemanaAMD(undefined)).toBe("—");
  });
  it("funciones heredadas usan el nuevo formato", () => {
    expect(formatearFechaHoraBogota(d)).toBe("26/12/10 14:35");
    expect(formatearFechaHoraCortaBogota(d)).toBe("26/12/10 14:35");
    expect(formatearFechaCortaBogota(d)).toBe("jue 26/12/10");
  });
});
