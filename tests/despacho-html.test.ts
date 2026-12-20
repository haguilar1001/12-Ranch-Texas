import { describe, expect, it } from "vitest";
import { despachoHtml, fechaLargaDespacho } from "@/lib/animales/despacho-html";

const podium = { id: "p", nombre: "PODIUM <X>", unidad_medida: "bulto", equivalencia_g: 40000, costo_unitario: 1, consumo_en_unidad_compra: false };

describe("correo del despacho", () => {
  it("nombra el día y marca lo que no alcanza, escapando el texto", () => {
    const html = despachoHtml({
      fecha: "2026-12-21",
      alimentos: [{ alimento_id: "p", alimento: podium, porTurno: { "07:00": 45328, "12:00": 0, "16:00": 0 }, total: 45328, existencia: 1000, falta: true }],
      turnos: [{ franja: "07:00", lineas: [{ categoria: "EQUINOS", destinos: 3, alimento: podium, base: 45328, suplemento: false }] }],
    }, "https://x/y");
    expect(fechaLargaDespacho("2026-12-21")).toBe("lunes 21/12/2026");
    expect(html).toContain("NO ALCANZA");
    expect(html).toContain("45,3 kg");
    expect(html).toContain("PODIUM &lt;X&gt;");
  });
});
