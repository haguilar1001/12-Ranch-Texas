import { describe, expect, it } from "vitest";
import { validarJornal, validarJornalero, resumirSemana } from "../lib/jornales/jornales";
import { diasSemana } from "../lib/extras/extras";

describe("jornales", () => {
  const base = { fecha: "2026-11-30", empleadoId: "e1", valor: 60000, descripcion: "  Pintó   la cerca ", unidad: "granja" };

  it("valida lo que se anota", () => {
    expect(validarJornal(base, "2026-12-02")).toEqual({ ok: true, datos: { fecha: "2026-11-30", empleado_id: "e1", valor: 60000, descripcion: "Pintó la cerca", unidad: "granja" } });
    expect(validarJornal({ ...base, fecha: "2026-12-05" }, "2026-12-02").ok).toBe(false); // día que no ha pasado
    expect(validarJornal({ ...base, empleadoId: "" }, "2026-12-02").ok).toBe(false); // sin jornalero registrado
    expect(validarJornal({ ...base, valor: 0 }, "2026-12-02").ok).toBe(false);
    expect(validarJornal({ ...base, descripcion: "" }, "2026-12-02").ok).toBe(false);
    expect(validarJornal({ ...base, unidad: "otra" }, "2026-12-02").ok).toBe(false);
  });

  it("el jornalero exige cédula, banco y cuenta (para el archivo de Bancolombia)", () => {
    const j = { nombre: " pedro  perez ", documento: "1.234.567", bancoCodigo: 1507, numeroCuenta: "300 123 4567", tipoTransaccion: 37, telefono: "" };
    expect(validarJornalero(j)).toEqual({ ok: true, datos: { nombre: "pedro perez", documento: "1234567", banco_codigo: 1507, numero_cuenta: "3001234567", tipo_transaccion: 37, telefono: null, pago_efectivo: false } });
    expect(validarJornalero({ ...j, documento: "" }).ok).toBe(false);
    expect(validarJornalero({ ...j, bancoCodigo: null }).ok).toBe(false);
    expect(validarJornalero({ ...j, bancoCodigo: 9999 }).ok).toBe(false);
    expect(validarJornalero({ ...j, numeroCuenta: "12" }).ok).toBe(false);
    expect(validarJornalero({ ...j, tipoTransaccion: 99 }).ok).toBe(false);
  });

  it("en efectivo solo exige nombre y cédula", () => {
    const j = { nombre: "elkin", documento: "1234567", efectivo: true, bancoCodigo: null, numeroCuenta: "", tipoTransaccion: 37, telefono: "" };
    expect(validarJornalero(j)).toEqual({ ok: true, datos: { nombre: "elkin", documento: "1234567", pago_efectivo: true, banco_codigo: null, numero_cuenta: null, tipo_transaccion: null, telefono: null } });
    expect(validarJornalero({ ...j, documento: "" }).ok).toBe(false);
    // Si ya trae banco completo, se guarda por si luego se le paga por banco.
    expect(validarJornalero({ ...j, bancoCodigo: 1007, numeroCuenta: "12345678" })).toMatchObject({ ok: true, datos: { pago_efectivo: true, banco_codigo: 1007, numero_cuenta: "12345678", tipo_transaccion: 37 } });
  });

  it("resume la semana por persona, por día y por unidad", () => {
    const dias = diasSemana("2026-11-30");
    const r = resumirSemana([
      { empleadoId: "p", nombre: "PEDRO PEREZ", documento: "1", fecha: "2026-11-30", valor: 60000, unidad: "granja" },
      { empleadoId: "p", nombre: "PEDRO PEREZ", documento: "1", fecha: "2026-12-01", valor: 60000, unidad: "parque" },
      { empleadoId: "a", nombre: "ANA RUIZ", documento: "2", fecha: "2026-12-01", valor: 50000, unidad: "parque" },
      { empleadoId: "x", nombre: "FUERA", documento: "3", fecha: "2026-12-08", valor: 99999, unidad: "parque" },
    ], dias);
    expect(r.filas.map((f) => [f.nombre, f.dias, f.total])).toEqual([["ANA RUIZ", 1, 50000], ["PEDRO PEREZ", 2, 120000]]);
    expect(r.porDia.slice(0, 2)).toEqual([60000, 110000]);
    expect(r.porUnidad).toEqual([{ unidad: "parque", total: 110000 }, { unidad: "granja", total: 60000 }]);
    expect(r.total).toBe(170000);
    expect(r.jornales).toBe(3);
  });
});
