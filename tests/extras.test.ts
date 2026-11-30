import { describe, expect, it } from "vitest";
import {
  tipoDia, lunesDe, diasSemana, tarifaVigente, valorJornada, liquidar, filasPab, filasP3, filasL15, faltantesPago, ENCABEZADO_P3, ENCABEZADO_L15,
} from "../lib/extras/extras";

const OPERARIO = [{ ordinario: 50_000, domingoFestivo: 60_000, vigenteDesde: "2024-01-01" }];

describe("tipo de día y tarifa", () => {
  it("domingo y festivo pagan la tarifa de domingo; el sábado es ordinario", () => {
    expect(tipoDia("2026-11-29")).toBe("domingo_festivo"); // domingo
    expect(tipoDia("2026-11-28")).toBe("ordinario"); // sábado
    expect(tipoDia("2026-11-16")).toBe("domingo_festivo"); // lunes festivo (Independencia de Cartagena)
    expect(tipoDia("2026-12-08")).toBe("domingo_festivo"); // Inmaculada Concepción
    expect(tipoDia("2026-11-24")).toBe("ordinario");
  });
  it("usa la tarifa vigente en la fecha", () => {
    const t = [...OPERARIO, { ordinario: 55_000, domingoFestivo: 65_000, vigenteDesde: "2026-12-01" }];
    expect(tarifaVigente(t, "2026-11-30")?.ordinario).toBe(50_000);
    expect(tarifaVigente(t, "2026-12-01")?.ordinario).toBe(55_000);
    expect(tarifaVigente(t, "2023-12-31")).toBeNull();
    expect(valorJornada(t, "2026-12-06")).toEqual({ tipo: "domingo_festivo", valor: 65_000 });
  });
  it("la semana va de lunes a domingo", () => {
    expect(lunesDe("2026-11-29")).toBe("2026-11-23");
    expect(lunesDe("2026-11-23")).toBe("2026-11-23");
    expect(diasSemana("2026-11-23")).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]);
  });
});

describe("liquidación semanal", () => {
  const dias = diasSemana("2026-11-23");
  const j = (empleadoId: string, nombre: string, fecha: string, valor: number, area = "PISCINA") => ({ empleadoId, nombre, fecha, valor, cargo: "OPERARIOS", area });
  it("suma por persona, por día y por área, y deja por fuera lo de otra semana", () => {
    const r = liquidar([
      j("a", "ANA", "2026-11-28", 50_000), j("a", "ANA", "2026-11-29", 60_000), j("b", "BETO", "2026-11-29", 60_000, "ASEO"),
      j("b", "BETO", "2026-11-30", 50_000, "ASEO"), // lunes siguiente: otra semana
    ], dias);
    expect(r.total).toBe(170_000);
    expect(r.jornadas).toBe(3);
    expect(r.filas.find((f) => f.nombre === "ANA")?.total).toBe(110_000);
    expect(r.porDia["2026-11-29"]).toBe(120_000);
    expect(r.porArea).toEqual([{ area: "PISCINA", personas: 1, total: 110_000 }, { area: "ASEO", personas: 1, total: 60_000 }]);
  });
});

describe("archivos de pago y contables", () => {
  const b = { nombre: "PERSONA DE PRUEBA CON UN NOMBRE MUY LARGO", documento: "1000000001", bancoCodigo: 1507, cuenta: "300 000 0001", tipoTransaccion: 37, centroCosto: 17, total: 160_000 };
  it("archivo PAB con el formato de Bancolombia", () => {
    const f = filasPab({ nitPagador: "900.000.001", tipoPago: "238", cuentaDebito: "12345678901", tipoCuentaDebito: "D", descripcion: "EXTRAS S48", fechaAplicacion: "2026-12-01" }, [b, { ...b, total: 0 }]);
    expect(f).toHaveLength(4); // 2 encabezados del pagador, encabezado de beneficiarios y 1 persona (la de 0 no va)
    expect(f[1][0]).toBe(900000001);
    expect(f[3]).toEqual([1, 1000000001, "PERSONA DE PRUEBA CON UN NOMBR", 37, 1507, "3000000001", "", "", "", "", 160000, "20261201"]);
  });
  it("planos P-3 y L-15 con sus columnas, consecutivos y cruce", () => {
    const p = { empresa: "X", numero: 8084, fecha: "2026-11-29", cuentaGasto: "5135100201", cuentaPasivo: "2335950000", cuentaBanco: "1110050200", numeroCausado: 8084, horaHHMMSS: "113840" };
    const p3 = filasP3(p, [b, { ...b, documento: "22" }]);
    expect(p3).toHaveLength(4);
    expect(p3.every((f) => f.length === ENCABEZADO_P3.length && f.length === 53)).toBe(true);
    expect(p3[0].slice(0, 6)).toEqual(["P", 3, 8084, 5135100201, "D", 160000]);
    expect(p3[1][17]).toBe("TURNOS EXTRAS");
    expect(p3[2][2]).toBe(8085); // segunda persona, siguiente documento
    expect(p3[1][47]).toBe("P-3");
    const l15 = filasL15({ ...p, numero: 3525 }, [b, { ...b, documento: "22" }]);
    expect(l15.every((f) => f.length === ENCABEZADO_L15.length && f.length === 43)).toBe(true);
    expect(l15[0].slice(0, 6)).toEqual(["L", 15, 3525, 2335950000, "D", 160000]);
    expect(l15[3][2]).toBe(3525); // un solo L-15 para todo el pago
    expect(l15[3][38]).toBe(8085); // cruza con el P-3 de la persona
  });
  it("avisa a quién no se le puede pagar por transferencia", () => {
    expect(faltantesPago({ ...b, cuenta: null, documento: "" })).toEqual(["cédula", "cuenta"]);
  });
});
