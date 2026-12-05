import { describe, expect, it } from "vitest";
import { leerFotosForm } from "../lib/fotos/leer";

const foto = (tipo = "image/jpeg", bytes = 10) => new File([new Uint8Array(bytes)], "f.jpg", { type: tipo });

describe("leer fotos del formulario", () => {
  it("acepta JPG, PNG y WEBP hasta el máximo", async () => {
    const fd = new FormData();
    fd.append("fotos", foto());
    fd.append("fotos", foto("image/png"));
    const r = await leerFotosForm(fd, "u1", 6);
    expect(Array.isArray(r) && r.map((f) => [f.mime, f.tamano, f.creado_por])).toEqual([["image/jpeg", 10, "u1"], ["image/png", 10, "u1"]]);
  });

  it("rechaza demasiadas, otro tipo o una muy pesada", async () => {
    const muchas = new FormData();
    for (let i = 0; i < 3; i++) muchas.append("fotos", foto());
    expect(await leerFotosForm(muchas, "u1", 2)).toBe("Máximo 2 fotos.");
    const pdf = new FormData();
    pdf.append("fotos", foto("application/pdf"));
    expect(typeof (await leerFotosForm(pdf, "u1", 6))).toBe("string");
    const pesada = new FormData();
    pesada.append("fotos", foto("image/jpeg", 2 * 1024 * 1024));
    expect(typeof (await leerFotosForm(pesada, "u1", 6))).toBe("string");
  });
});
