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
