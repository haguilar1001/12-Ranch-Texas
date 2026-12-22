import { aplicarDescuento, empresaConMismoNombre, idDeTarifa, siguienteLote, tipoDeTarifa, valoresDeTarifas } from "@/lib/bonos/bonos";
import { describe, expect, it } from "vitest";
import {
  vigenciaPorDefecto, estaVencida, valorVigente, saldoLinea, cantidadActiva, estadoLinea, totalizar, totalesEntrega,
  vencimientosPorRegistrar, repartirRedencion, validarRedencion, validarEntrega, validarAnulacionEntrega,
  validarCambioVencimiento, validarValorPaquete, type ValorPaquete,
  entregaCerrable, ingresoVencidos, validarTotalesEntrega, MAX_CANTIDAD_LINEA,
} from "../lib/bonos/bonos";

const HOY = "2027-03-15";

describe("bonos · vigencia", () => {
  it("vence el 31 de diciembre del año de la entrega y ese día todavía se redime", () => {
    expect(vigenciaPorDefecto("2027-03-05")).toBe("2027-12-31");
    expect(vigenciaPorDefecto("2027-12-31")).toBe("2027-12-31");
    expect(estaVencida("2027-12-31", "2027-12-31")).toBe(false);
    expect(estaVencida("2027-12-31", "2028-01-01")).toBe(true);
  });
});

describe("bonos · valor vigente del paquete", () => {
  const vs: ValorPaquete[] = [
    { valorParque: 55_000, valorRestaurante: 33_000, vigenteDesde: "2026-01-01", vigenteHasta: "2027-01-31" },
    { valorParque: 60_000, valorRestaurante: 35_000, vigenteDesde: "2027-02-01", vigenteHasta: null },
  ];
  it("toma la fila que cubre la fecha", () => {
    expect(valorVigente(vs, "2027-01-15")?.valorParque).toBe(55_000);
    expect(valorVigente(vs, "2027-02-01")?.valorParque).toBe(60_000);
    expect(valorVigente(vs, "2025-12-31")).toBeNull();
  });
});

describe("bonos · saldo y estado", () => {
  it("saldo = entregado − redimido (sin anuladas) − vencido, nunca negativo", () => {
    expect(cantidadActiva([{ cantidad: 5 }, { cantidad: 3, anulada: true }, { cantidad: 2 }])).toBe(7);
    expect(saldoLinea({ cantidad: 100, redimido: 30, vencido: 0 })).toBe(70);
    expect(saldoLinea({ cantidad: 100, redimido: 30, vencido: 70 })).toBe(0);
    expect(saldoLinea({ cantidad: 10, redimido: 12, vencido: 0 })).toBe(0);
  });
  it("estados", () => {
    const base = { cantidad: 100, redimido: 10, vencido: 0, vence: "2027-12-31" };
    expect(estadoLinea(base, HOY)).toBe("vigente");
    expect(estadoLinea(base, "2027-12-01")).toBe("por_vencer");
    expect(estadoLinea(base, "2028-01-01")).toBe("vencido");
    expect(estadoLinea({ ...base, vencido: 90 }, "2028-01-02")).toBe("vencido");
    expect(estadoLinea({ ...base, redimido: 100 }, "2028-01-02")).toBe("agotado");
    expect(estadoLinea({ ...base, anulada: true }, HOY)).toBe("anulado");
  });
  it("totales en cantidades y en pesos (parque y restaurante por separado)", () => {
    const t = totalizar([
      { cantidad: 681, redimido: 81, vencido: 0, vence: "2027-12-31", valorParque: 55_000, valorRestaurante: 33_000 },
      { cantidad: 10, redimido: 0, vencido: 0, vence: "2027-01-31", valorParque: 55_000, valorRestaurante: 30_000 }, // vencida sin cerrar
      { cantidad: 50, redimido: 0, vencido: 0, vence: "2027-12-31", valorParque: 45_000, valorRestaurante: 0, anulada: true },
    ], HOY);
    expect(t.entregado).toBe(691);
    expect(t.saldo).toBe(610);
    expect(t.saldoVencidoSinCerrar).toBe(10);
    expect(t.valorSaldo).toEqual({ parque: 610 * 55_000, restaurante: 600 * 33_000 + 10 * 30_000 });
    expect(t.valorRedimido.parque).toBe(81 * 55_000);
  });
  it("totales de la entrega se recalculan del detalle", () => {
    expect(totalesEntrega([
      { cantidad: 681, valorParque: 55_000, valorRestaurante: 33_000 },
      { cantidad: 695, valorParque: 55_000, valorRestaurante: 30_000 },
    ])).toEqual({ cantidad: 1376, parque: 1376 * 55_000, restaurante: 681 * 33_000 + 695 * 30_000, total: 1376 * 55_000 + 681 * 33_000 + 695 * 30_000 });
  });
});

describe("bonos · cierre de vencidos", () => {
  const ent = {
    vence: "2027-12-31", anulada: false,
    lineas: [
      { id: "a", cantidad: 100, redimido: 60, yaCerrada: false, valorParque: 55_000, valorRestaurante: 33_000 },
      { id: "b", cantidad: 20, redimido: 20, yaCerrada: false, valorParque: 55_000, valorRestaurante: 30_000 },
      { id: "c", cantidad: 10, redimido: 0, yaCerrada: true, valorParque: 45_000, valorRestaurante: 0 },
    ],
  };
  it("registra el saldo de cada línea como ingreso, solo después del vencimiento", () => {
    expect(vencimientosPorRegistrar(ent, "2027-12-31")).toEqual([]);
    expect(vencimientosPorRegistrar(ent, "2028-01-01")).toEqual([{ detalleId: "a", cantidad: 40, valorParque: 40 * 55_000, valorRestaurante: 40 * 33_000 }]);
  });
  it("es idempotente y no toca entregas anuladas", () => {
    const cerrada = { ...ent, lineas: ent.lineas.map((l) => ({ ...l, yaCerrada: true })) };
    expect(vencimientosPorRegistrar(cerrada, "2028-01-02")).toEqual([]);
    expect(vencimientosPorRegistrar({ ...ent, anulada: true }, "2028-01-02")).toEqual([]);
  });
});

describe("bonos · redención (parte 2)", () => {
  const ls = [
    { id: "jul", fechaEntrega: "2027-07-03", vence: "2027-12-31", saldo: 30 },
    { id: "abr", fechaEntrega: "2027-04-06", vence: "2027-12-31", saldo: 5 },
    { id: "venc", fechaEntrega: "2027-01-10", vence: "2027-02-28", saldo: 50 },
  ];
  it("reparte primero contra la entrega más vieja y salta lo vencido", () => {
    expect(repartirRedencion(8, ls, HOY)).toEqual({ aplicaciones: [{ detalleId: "abr", cantidad: 5 }, { detalleId: "jul", cantidad: 3 }], faltante: 0 });
    expect(repartirRedencion(40, ls, HOY).faltante).toBe(5);
  });
  it("rechaza más de lo que queda, lote vencido y cantidades inválidas", () => {
    expect(validarRedencion(8, ls, HOY).ok).toBe(true);
    const sobre = validarRedencion(36, ls, HOY);
    expect(sobre.ok).toBe(false);
    if (!sobre.ok) expect(sobre.error).toContain("35");
    const vencido = validarRedencion(1, [ls[2]], HOY);
    expect(vencido.ok).toBe(false);
    if (!vencido.ok) expect(vencido.error).toContain("vencido");
    expect(validarRedencion(0, ls, HOY).ok).toBe(false);
    expect(validarRedencion(1.5, ls, HOY).ok).toBe(false);
    expect(validarRedencion(1, [], HOY).ok).toBe(false);
    expect(validarRedencion(1, [{ ...ls[0], anulada: true }], HOY).ok).toBe(false);
  });
});

describe("bonos · validaciones de captura", () => {
  const e = { clienteId: "x", lote: 23, fechaEntrega: "2027-03-05", vence: null, motivoVence: null, lineas: [{ paqueteId: "p1", cantidad: 681 }, { paqueteId: "p2", cantidad: 695 }] };
  it("entrega válida con vigencia por defecto", () => {
    expect(validarEntrega(e, HOY)).toEqual({ ok: true, datos: { anio: 2027, vence: "2027-12-31", motivoVence: null } });
  });
  it("cambiar la vigencia exige motivo", () => {
    expect(validarEntrega({ ...e, vence: "2028-02-28" }, HOY).ok).toBe(false);
    expect(validarEntrega({ ...e, vence: "2028-02-28", motivoVence: "Convenio con prórroga" }, HOY)).toEqual({ ok: true, datos: { anio: 2027, vence: "2028-02-28", motivoVence: "Convenio con prórroga" } });
    expect(validarEntrega({ ...e, vence: "2027-01-01", motivoVence: "Error de digitación" }, HOY).ok).toBe(false); // antes de la entrega
  });
  it("rechaza datos incompletos", () => {
    expect(validarEntrega({ ...e, clienteId: "" }, HOY).ok).toBe(false);
    expect(validarEntrega({ ...e, lote: -1 }, HOY).ok).toBe(false);
    expect(validarEntrega({ ...e, fechaEntrega: "2027-03-16" }, HOY).ok).toBe(false); // futura
    expect(validarEntrega({ ...e, lineas: [] }, HOY).ok).toBe(false);
    expect(validarEntrega({ ...e, lineas: [{ paqueteId: "p1", cantidad: 0 }] }, HOY).ok).toBe(false);
    expect(validarEntrega({ ...e, lote: 0 }, HOY).ok).toBe(true); // el lote 0 existe en el Excel
  });
  it("anulación: con motivo, sin redenciones y sin cierre", () => {
    const ok = { anulada: false, redencionesActivas: 0, cerrada: false };
    expect(validarAnulacionEntrega(ok, "Lote mal digitado").ok).toBe(true);
    expect(validarAnulacionEntrega(ok, "").ok).toBe(false);
    expect(validarAnulacionEntrega({ ...ok, redencionesActivas: 1 }, "Lote mal digitado").ok).toBe(false);
    expect(validarAnulacionEntrega({ ...ok, cerrada: true }, "Lote mal digitado").ok).toBe(false);
    expect(validarAnulacionEntrega({ ...ok, anulada: true }, "Lote mal digitado").ok).toBe(false);
  });
  it("cambio de vencimiento: antes del cierre y con motivo", () => {
    const ent = { anulada: false, cerrada: false, fechaEntrega: "2027-03-05", vence: "2027-12-31" };
    expect(validarCambioVencimiento(ent, "2028-01-31", "Prórroga pedida por la empresa").ok).toBe(true);
    expect(validarCambioVencimiento({ ...ent, cerrada: true }, "2028-01-31", "Prórroga pedida por la empresa").ok).toBe(false);
    expect(validarCambioVencimiento(ent, "2027-12-31", "Misma fecha").ok).toBe(false);
    expect(validarCambioVencimiento(ent, "2028-01-31", "").ok).toBe(false);
  });
  it("valor de paquete: enteros de 0 o más y motivo", () => {
    expect(validarValorPaquete({ valorParque: 0, valorRestaurante: 0, vigenteDesde: "2027-01-01", motivo: "Cortesía" }).ok).toBe(true);
    expect(validarValorPaquete({ valorParque: 55_000.5, valorRestaurante: 0, vigenteDesde: "2027-01-01", motivo: "Nuevo" }).ok).toBe(false);
    expect(validarValorPaquete({ valorParque: 55_000, valorRestaurante: 0, vigenteDesde: "2027-13-01", motivo: "Nuevo" }).ok).toBe(false);
  });
});

import { previsualizarCierre, porVencer, filasSaldoExcel, filasAgrupadasExcel, type LineaReporte } from "../lib/bonos/reportes";

describe("bonos · reportes de pantalla", () => {
  const base: LineaReporte = {
    cliente: "DIAN", anio: 2027, lote: 1, paquete: "OPCION 1", descripcion: null, entregaNumero: 1, fechaEntrega: "2027-02-01", vence: "2027-12-31",
    cerrada: false, anulada: false, cantidad: 10, redimido: 4, vencido: 0, saldo: 6, valorParque: 55_000, valorRestaurante: 33_000, descuentoParque: 0, estado: "vigente",
  };
  const ls: LineaReporte[] = [
    base,
    { ...base, lote: 2, vence: "2027-03-01", estado: "vencido" },
    { ...base, lote: 3, vence: "2027-03-01", cerrada: true, vencido: 6, saldo: 0, estado: "vencido" },
    { ...base, lote: 4, vence: "2027-03-01", anulada: true, estado: "anulado" },
    { ...base, lote: 5, vence: "2027-03-20", estado: "por_vencer" },
  ];
  it("previsualizarCierre toma solo lo vencido, con saldo, activo y sin cerrar", () => {
    const p = previsualizarCierre(ls, "2027-03-15");
    expect(p.lineas).toBe(1);
    expect(p.cantidad).toBe(6);
    expect(p.valorParque).toBe(330_000);
    expect(p.valorRestaurante).toBe(198_000);
  });
  it("el día del vencimiento todavía no se cierra", () => {
    expect(previsualizarCierre(ls, "2027-03-01").lineas).toBe(0);
  });
  it("porVencer suma el saldo de las líneas por vencer", () => {
    expect(porVencer(ls)).toEqual({ cantidad: 6, valor: 6 * 88_000 });
  });
  it("el Excel totaliza sin contar anuladas", () => {
    const f = filasSaldoExcel(ls);
    const total = f[f.length - 1];
    expect(total[9]).toBe(40);
    expect(total[12]).toBe(18);
    expect(total[15]).toBe(18 * 55_000);
  });
  it("agrupa por empresa", () => {
    const f = filasAgrupadasExcel(ls, ["Empresa"], (l) => [l.cliente]);
    expect(f).toHaveLength(2);
    expect(f[1][1]).toBe(40);
  });
});

describe("bonos · revisión: cierre, ingreso y límites", () => {
  it("1. una entrega prorrogada ya no es cerrable (no se cierra con 0 vencimientos)", () => {
    const e = { anulada: false, cerrada: false, vence: "2027-12-31" };
    expect(entregaCerrable(e, "2028-01-01")).toBe(true);
    expect(entregaCerrable({ ...e, vence: "2028-01-31" }, "2028-01-01")).toBe(false); // prorrogada
    expect(entregaCerrable(e, "2027-12-31")).toBe(false); // el día del vencimiento todavía se redime
    expect(entregaCerrable({ ...e, cerrada: true }, "2028-01-01")).toBe(false);
    expect(entregaCerrable({ ...e, anulada: true }, "2028-01-01")).toBe(false);
  });
  it("5. el ingreso por vencidos es solo parque; el restaurante es informativo y las anuladas no cuentan", () => {
    const r = ingresoVencidos([
      { cantidad: 40, valorParque: 40 * 55_000, valorRestaurante: 40 * 33_000 },
      { cantidad: 10, valorParque: 10 * 45_000, valorRestaurante: 0 },
      { cantidad: 99, valorParque: 99 * 55_000, valorRestaurante: 99 * 30_000, anulada: true },
    ]);
    expect(r).toEqual({ cantidad: 50, ingresoParque: 40 * 55_000 + 10 * 45_000, restauranteInformativo: 40 * 33_000 });
    expect(ingresoVencidos([])).toEqual({ cantidad: 0, ingresoParque: 0, restauranteInformativo: 0 });
  });
  it("9. tope de cantidad por línea y de totales (INTEGER de PostgreSQL)", () => {
    const e = { clienteId: "x", lote: 1, fechaEntrega: "2027-03-05", vence: null, motivoVence: null, lineas: [{ paqueteId: "p", cantidad: MAX_CANTIDAD_LINEA }] };
    expect(validarEntrega(e, HOY).ok).toBe(true);
    const sobre = validarEntrega({ ...e, lineas: [{ paqueteId: "p", cantidad: MAX_CANTIDAD_LINEA + 1 }] }, HOY);
    expect(sobre.ok).toBe(false);
    if (!sobre.ok) expect(sobre.error).toContain("20.000");
    expect(validarTotalesEntrega([{ cantidad: 20_000, valorParque: 55_000, valorRestaurante: 33_000 }]).ok).toBe(true); // 1.760 millones
    expect(validarTotalesEntrega([{ cantidad: 20_000, valorParque: 100_000, valorRestaurante: 33_000 }]).ok).toBe(false); // 2.660 millones en una línea
    expect(validarTotalesEntrega(Array.from({ length: 2 }, () => ({ cantidad: 15_000, valorParque: 55_000, valorRestaurante: 33_000 }))).ok).toBe(false); // 2.640 millones en total
    expect(validarValorPaquete({ valorParque: 10_000_001, valorRestaurante: 0, vigenteDesde: "2027-01-01", motivo: "Nuevo" }).ok).toBe(false);
  });
});

describe("empresa nueva desde la entrega", () => {
  const ya = [{ nombre: "COMFAMILIAR" }, { nombre: "INVERSIONES PEÑA S.A.S." }];
  it("reconoce el mismo nombre sin importar tildes, mayúsculas, puntos ni espacios", () => {
    expect(empresaConMismoNombre(" comfamiliar ", ya)?.nombre).toBe("COMFAMILIAR");
    expect(empresaConMismoNombre("Inversiones  Pena S.A.S", ya)?.nombre).toBe("INVERSIONES PEÑA S.A.S.");
  });
  it("un nombre distinto o vacío no coincide", () => {
    expect(empresaConMismoNombre("COMFAMILIAR ATLÁNTICO", ya)).toBeNull();
    expect(empresaConMismoNombre("", ya)).toBeNull();
  });
});

describe("descuento de la entrega (solo parque)", () => {
  const neto = (lista: number, tipo: "porcentaje" | "pesos", valor: number) => aplicarDescuento(lista, { tipo, valor });
  it("sin descuento queda el valor de lista", () => {
    expect(aplicarDescuento(55_000, null)).toEqual({ ok: true, datos: { valorParque: 55_000, descuento: 0, porcentaje: null } });
    expect(neto(0, "pesos", 0).ok).toBe(true);
  });
  it("en % redondea al peso por bono", () => {
    expect(neto(55_000, "porcentaje", 10)).toEqual({ ok: true, datos: { valorParque: 49_500, descuento: 5_500, porcentaje: 10 } });
    expect(neto(55_555, "porcentaje", 12.5)).toEqual({ ok: true, datos: { valorParque: 48_611, descuento: 6_944, porcentaje: 12.5 } });
    expect(neto(55_000, "porcentaje", 100)).toMatchObject({ datos: { valorParque: 0 } });
  });
  it("en pesos por bono", () => {
    expect(neto(55_000, "pesos", 5_000)).toEqual({ ok: true, datos: { valorParque: 50_000, descuento: 5_000, porcentaje: null } });
  });
  it("rechaza lo que no cuadra", () => {
    expect(neto(55_000, "porcentaje", 101).ok).toBe(false);
    expect(neto(55_000, "pesos", 55_001).ok).toBe(false);
    expect(neto(55_000, "pesos", 10.5).ok).toBe(false);
    expect(neto(55_000, "pesos", -1).ok).toBe(false);
    expect(neto(55_000, "porcentaje", NaN).ok).toBe(false);
    expect(neto(0, "porcentaje", 10).ok).toBe(false);
  });
});

describe("tarifas de taquilla vendidas en bonos", () => {
  const t = (valor: number, desde: string, hasta: string | null) => ({ valor, desde: new Date(desde), hasta: hasta ? new Date(hasta) : null });
  it("manda la tarifa que queda rigiendo al cerrar el día de Bogotá", () => {
    const vs = valoresDeTarifas([
      t(60_000, "2020-01-01T00:00:00Z", "2026-09-24T16:01:00Z"),
      t(70_000, "2026-09-24T16:01:00Z", "2026-09-24T16:17:00Z"),
      t(65_000, "2026-09-24T16:17:00Z", null),
    ]);
    expect(valorVigente(vs, "2026-09-23")?.valorParque).toBe(60_000);
    expect(valorVigente(vs, "2026-09-24")?.valorParque).toBe(65_000);
    expect(valorVigente(vs, "2027-01-01")).toMatchObject({ valorParque: 65_000, valorRestaurante: 0 });
  });
  it("usa el día de Bogotá, no el de UTC, y respeta un cierre a las 23:59:59", () => {
    const vs = valoresDeTarifas([t(60_000, "2026-01-01T05:00:00Z", "2027-01-01T04:59:59Z"), t(66_000, "2027-01-01T05:00:00Z", null)]);
    expect(valorVigente(vs, "2026-12-31")?.valorParque).toBe(60_000);
    expect(valorVigente(vs, "2027-01-01")?.valorParque).toBe(66_000);
  });
  it("dos tarifas que arrancan el mismo día: vale la que sigue abierta", () => {
    const cerrada = t(65_000, "2020-01-01T00:00:00Z", "2026-09-24T16:01:00Z"), abierta = t(60_000, "2020-01-01T00:00:00Z", null);
    for (const vs of [[cerrada, abierta], [abierta, cerrada]]) {
      expect(valorVigente(valoresDeTarifas(vs), "2026-12-22")?.valorParque).toBe(60_000);
      expect(valorVigente(valoresDeTarifas(vs), "2025-01-01")?.valorParque).toBe(60_000);
    }
  });
  it("una tarifa cerrada sin reemplazo deja de valer", () => {
    expect(valorVigente(valoresDeTarifas([t(60_000, "2026-01-01T05:00:00Z", "2026-06-01T05:00:00Z")]), "2026-06-01")).toBeNull();
  });
  it("distingue el id de una tarifa del de un paquete", () => {
    expect(tipoDeTarifa(idDeTarifa("abc"))).toBe("abc");
    expect(tipoDeTarifa("9e73df28-8f31")).toBeNull();
  });
});

describe("número de lote automático", () => {
  it("año + consecutivo, sin contar los lotes viejos ni los de otro año", () => {
    expect(siguienteLote(2026, [])).toBe(20260001);
    expect(siguienteLote(2026, [0, 1, 121, 779])).toBe(20260001);
    expect(siguienteLote(2026, [121, 20260001, 20260007, 20270003])).toBe(20260008);
    expect(siguienteLote(2027, [20260008])).toBe(20270001);
  });
});
