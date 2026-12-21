import { describe, expect, it, vi } from "vitest";
import {
  FIN_BONOS_VIEJOS, CODIGO_TIPO_BONO, bonoViejoRetirado, tipoEnBotonera, normalizarBonos, lineasDeRedencion,
  previsualizarRedencion, etiquetaBono, MAX_BONOS_POR_LINEA, errorPrepagado, bonosViejosRetiradosEn, type LineaTaquilla,
} from "../lib/bonos/taquilla";
import { validarRedencion, cantidadARevencer, repartirRetoma } from "../lib/bonos/bonos";
import { calcularTotales, validarVenta, type LineaVenta } from "../lib/ventas/calculo";
import { montoPrepagado } from "../lib/caja/medios";

// crearVenta: solo se prueban aquí los rechazos que ocurren ANTES de la transacción (la parte con
// bloqueos, anulación y corrección se verifica contra la base local con scripts/verificar-bonos-taquilla.ts).
const tipos = [
  { id: "t-coomeva", codigo: "bono_coomeva", nombre: "BONO COOMEVA", requiere_escaneo: true, permite_descuento: false, disponible_dias: "todos", solo_administrador: false },
  { id: "t-bono", codigo: CODIGO_TIPO_BONO, nombre: "BONO EMPRESARIAL", requiere_escaneo: false, permite_descuento: false, disponible_dias: "todos", solo_administrador: false },
  { id: "t-web", codigo: "pagina_web", nombre: "PÁGINA WEB", requiere_escaneo: true, permite_descuento: false, disponible_dias: "todos", solo_administrador: false },
];
vi.mock("../lib/db", () => ({
  prisma: {
    venta: { findUnique: async () => null },
    tipoVisitante: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) => tipos.filter((t) => where.id.in.includes(t.id)),
      findUnique: async () => null,
    },
    tarifa: { findFirst: async () => ({ id: "tar", valor: 45_000 }) },
    medioPago: { findUnique: async ({ where }: { where: { codigo: string } }) => (where.codigo === "prepagado" ? { id: "m-pre" } : null) },
    ventaDetalle: { findMany: async () => [{ tipo_visitante: { codigo: "bono_comfamiliar", nombre: "BONO COMFAMILIAR" } }, { tipo_visitante: { codigo: "adulto", nombre: "ADULTO" } }] },
    $transaction: async () => { throw new Error("no debería llegar a la transacción"); },
  },
}));
const { crearVenta } = await import("../lib/ventas/registrar");
const { entradasTaquilla } = await import("../lib/flujo/flujo-bd");
const ctx = (hoy: string) => ({ usuarioId: "u", usuarioNombre: "U", usuarioRol: "cajero", turnoId: "t", cajaNombre: "C", hoy });

describe("bonos en taquilla · corte de los tipos viejos", () => {
  it("el corte es el 31-dic-2026, en un solo lugar", () => {
    expect(FIN_BONOS_VIEJOS).toBe("2026-12-31");
  });
  it("hasta el 31-dic-2026 los tipos viejos siguen; desde el 1-ene-2027 se retiran", () => {
    for (const c of ["bono_comfamiliar", "bono_coomeva", "redencion_bono", "coomeva_qr"]) {
      expect(bonoViejoRetirado(c, "2026-12-31")).toBe(false);
      expect(bonoViejoRetirado(c, "2027-01-01")).toBe(true);
      expect(tipoEnBotonera(c, "2026-12-31")).toBe(true);
      expect(tipoEnBotonera(c, "2027-01-01")).toBe(false);
    }
  });
  it("Página Web y los tipos normales no se tocan", () => {
    expect(tipoEnBotonera("pagina_web", "2027-06-01")).toBe(true);
    expect(tipoEnBotonera("adulto", "2027-06-01")).toBe(true);
  });
  it("el tipo de redención nunca sale como botón", () => {
    expect(tipoEnBotonera(CODIGO_TIPO_BONO, "2026-12-01")).toBe(false);
    expect(tipoEnBotonera(CODIGO_TIPO_BONO, "2027-06-01")).toBe(false);
  });

  it("el servidor rechaza un bono viejo desde el 1-ene-2027 (aunque venga escaneado)", async () => {
    const r = await crearVenta(ctx("2027-01-01"), {
      lineas: [{ tipo_visitante_id: "t-coomeva", cantidad: 1, tipo_linea: "pago", escaneado: true }],
      pagos: [{ medio_pago_id: "m", monto: 45_000 }],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/ya no se recibe/);
  });
  it("el 31-dic-2026 el bono viejo todavía pasa el corte (y sigue exigiendo el escaneo)", async () => {
    const r = await crearVenta(ctx("2026-12-31"), {
      lineas: [{ tipo_visitante_id: "t-coomeva", cantidad: 1, tipo_linea: "pago", escaneado: false }],
      pagos: [{ medio_pago_id: "m", monto: 45_000 }],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Falta escanear/);
  });
  it("la línea de bono empresarial no se puede mandar suelta (su precio sale de la entrega)", async () => {
    const r = await crearVenta(ctx("2027-03-01"), {
      lineas: [{ tipo_visitante_id: "t-bono", cantidad: 1, tipo_linea: "pago" }],
      pagos: [],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Redimir bono/);
  });
  it("rechaza bonos mal armados antes de tocar la base", async () => {
    const r = await crearVenta(ctx("2027-03-01"), { lineas: [], bonos: [{ clienteId: "c", anio: 2027, lote: 3, paqueteId: "p", cantidad: 0 }], pagos: [] });
    expect(r.ok).toBe(false);
  });
});

describe("bonos en taquilla · lo que manda el cajero", () => {
  it("junta el mismo lote y paquete en una sola fila y ordena por año, lote y paquete", () => {
    const r = normalizarBonos([
      { clienteId: "c", anio: 2027, lote: 9, paqueteId: "p1", cantidad: 2 },
      { clienteId: "c", anio: 2027, lote: 3, paqueteId: "p2", cantidad: 1 },
      { clienteId: "c", anio: 2027, lote: 9, paqueteId: "p1", cantidad: 3 },
    ]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.bonos).toEqual([
      { clienteId: "c", anio: 2027, lote: 3, paqueteId: "p2", cantidad: 1 },
      { clienteId: "c", anio: 2027, lote: 9, paqueteId: "p1", cantidad: 5 },
    ]);
  });
  it("rechaza cantidades no enteras, cero o por encima del tope", () => {
    expect(normalizarBonos([{ clienteId: "c", anio: 2027, lote: 1, paqueteId: "p", cantidad: 1.5 }]).ok).toBe(false);
    expect(normalizarBonos([{ clienteId: "c", anio: 2027, lote: 1, paqueteId: "p", cantidad: 0 }]).ok).toBe(false);
    expect(normalizarBonos([{ clienteId: "c", anio: 2027, lote: 1, paqueteId: "p", cantidad: MAX_BONOS_POR_LINEA + 1 }]).ok).toBe(false);
    expect(normalizarBonos([{ clienteId: "", anio: 2027, lote: 1, paqueteId: "p", cantidad: 1 }]).ok).toBe(false);
    expect(normalizarBonos(undefined)).toEqual({ ok: true, bonos: [] });
  });
  it("etiqueta del tiquete", () => {
    expect(etiquetaBono({ cliente: "COMFAMILIAR", lote: 12, anio: 2027, paquete: "OPCION 1 ADULTO", cantidad: 3 }))
      .toBe("Bono · COMFAMILIAR · Lote 12/2027 · OPCION 1 ADULTO × 3");
  });
});

describe("bonos en taquilla · precio de las líneas", () => {
  it("una línea por valor de parque distinto; el detalle cuadra con lo redimido", () => {
    const g = lineasDeRedencion([
      { redencionId: "r1", cantidad: 2, valorParqueUnitario: 55_000 },
      { redencionId: "r2", cantidad: 3, valorParqueUnitario: 60_000 },
      { redencionId: "r3", cantidad: 1, valorParqueUnitario: 55_000 },
    ]);
    expect(g).toEqual([
      { valorParque: 55_000, cantidad: 3, redencionIds: ["r1", "r3"] },
      { valorParque: 60_000, cantidad: 3, redencionIds: ["r2"] },
    ]);
    const lineas: LineaVenta[] = g.map((x) => ({ tipo_visitante_id: "bono", cantidad: x.cantidad, valor_lista: x.valorParque, valor_cobrado: x.valorParque, tipo_linea: "pago" }));
    const t = calcularTotales(lineas);
    expect(t.total_cobrado).toBe(3 * 55_000 + 3 * 60_000);
    expect(t.total_descuento).toBe(0);
    expect(t.cantidad_asistentes).toBe(6); // una manilla por bono
  });
  it("un paquete de $ 0 (cortesía, eventos) redime en $ 0 y la venta valida sin pagos", () => {
    const g = lineasDeRedencion([{ redencionId: "r", cantidad: 4, valorParqueUnitario: 0 }]);
    const lineas: LineaVenta[] = g.map((x) => ({ tipo_visitante_id: "bono", cantidad: x.cantidad, valor_lista: 0, valor_cobrado: 0, tipo_linea: "pago" }));
    expect(validarVenta(lineas, []).ok).toBe(true);
    expect(calcularTotales(lineas).cantidad_asistentes).toBe(4);
  });
  it("tiquete mixto: entrada normal en efectivo + bono con PREPAGADO", () => {
    const lineas: LineaVenta[] = [
      { tipo_visitante_id: "adulto", cantidad: 2, valor_lista: 60_000, valor_cobrado: 60_000, tipo_linea: "pago" },
      { tipo_visitante_id: "bono:1", cantidad: 3, valor_lista: 55_000, valor_cobrado: 55_000, tipo_linea: "pago" },
    ];
    const prepago = montoPrepagado(lineas, (id) => id.startsWith("bono:"));
    expect(prepago).toBe(165_000);
    expect(validarVenta(lineas, [{ medio_pago_id: "efectivo", monto: 120_000 }, { medio_pago_id: "prepagado", monto: prepago }]).ok).toBe(true);
    expect(validarVenta(lineas, [{ medio_pago_id: "efectivo", monto: 120_000 }]).ok).toBe(false);
  });
});

describe("bonos en taquilla · vista previa y validación (FIFO, vencidos, saldo)", () => {
  const L = (id: string, fechaEntrega: string, saldo: number, valorParque: number, vence = "2027-12-31"): LineaTaquilla => ({ id, fechaEntrega, vence, saldo, valorParque });
  it("reparte primero contra la entrega más vieja y valora cada parte con su foto", () => {
    const p = previsualizarRedencion(5, [L("b", "2027-07-01", 10, 60_000), L("a", "2027-04-01", 3, 55_000)], "2027-08-01");
    expect(p.faltante).toBe(0);
    expect(p.valor).toBe(3 * 55_000 + 2 * 60_000);
    expect(p.porValor).toEqual([{ valorParque: 55_000, cantidad: 3 }, { valorParque: 60_000, cantidad: 2 }]);
  });
  it("el día del vencimiento todavía se redime; al día siguiente no", () => {
    const ls = [{ id: "a", fechaEntrega: "2027-04-01", vence: "2027-12-31", saldo: 5 }];
    expect(validarRedencion(1, ls, "2027-12-31").ok).toBe(true);
    const v = validarRedencion(1, ls, "2028-01-01");
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.error).toMatch(/vencido/);
  });
  it("no deja redimir más del saldo", () => {
    const v = validarRedencion(6, [{ id: "a", fechaEntrega: "2027-04-01", vence: "2027-12-31", saldo: 5 }], "2027-05-01");
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.error).toMatch(/Solo quedan 5/);
    expect(previsualizarRedencion(6, [L("a", "2027-04-01", 5, 55_000)], "2027-05-01").faltante).toBe(1);
  });
});

describe("revisión · anular después del cierre (1)", () => {
  it("si la entrega ya se cerró, lo devuelto pasa a vencido (ingreso); si sigue abierta, vuelve al saldo", () => {
    // Línea de 10: 6 redimidos, 4 vencidos en el cierre; se anula una venta de 2 → redimido 4.
    expect(cantidadARevencer({ cerrada: true, anulada: false, cantidad: 10, redimido: 4, vencido: 4 })).toBe(2);
    expect(cantidadARevencer({ cerrada: false, anulada: false, cantidad: 10, redimido: 4, vencido: 0 })).toBe(0);
    expect(cantidadARevencer({ cerrada: true, anulada: false, cantidad: 10, redimido: 6, vencido: 4 })).toBe(0);
    expect(cantidadARevencer({ cerrada: true, anulada: true, cantidad: 10, redimido: 0, vencido: 0 })).toBe(0);
  });
});

describe("revisión · corrección después del vencimiento (2)", () => {
  const pool = [
    { clienteId: "c", anio: 2027, lote: 3, paqueteId: "p", cantidad: 2, fechaEntrega: "2027-07-01" },
    { clienteId: "c", anio: 2027, lote: 3, paqueteId: "p", cantidad: 3, fechaEntrega: "2027-04-01" },
    { clienteId: "c", anio: 2027, lote: 4, paqueteId: "p", cantidad: 9, fechaEntrega: "2027-04-01" },
  ];
  it("retoma hasta lo que redimió la original de ese lote y paquete, primero la entrega más vieja", () => {
    expect(repartirRetoma({ clienteId: "c", anio: 2027, lote: 3, paqueteId: "p", cantidad: 4 }, pool)).toEqual([{ indice: 1, cantidad: 3 }, { indice: 0, cantidad: 1 }]);
    expect(repartirRetoma({ clienteId: "c", anio: 2027, lote: 3, paqueteId: "p", cantidad: 8 }, pool).reduce((t, a) => t + a.cantidad, 0)).toBe(5);
    expect(repartirRetoma({ clienteId: "otra", anio: 2027, lote: 3, paqueteId: "p", cantidad: 1 }, pool)).toEqual([]);
  });
  it("la vista previa toma primero lo retomado aunque esté vencido; lo que pase de ahí exige saldo vigente", () => {
    const vencida: LineaTaquilla = { id: "a", fechaEntrega: "2027-04-01", vence: "2027-12-31", saldo: 3, valorParque: 55_000, retoma: 3 };
    const p = previsualizarRedencion(3, [vencida], "2028-01-02");
    expect(p).toEqual({ valor: 165_000, faltante: 0, porValor: [{ valorParque: 55_000, cantidad: 3 }] });
    expect(previsualizarRedencion(4, [vencida], "2028-01-02").faltante).toBe(1);
  });
});

describe("revisión · PREPAGADO con tope (4)", () => {
  it("PREPAGADO no puede pasar de lo que ya venía pago", () => {
    expect(errorPrepagado([{ medio_pago_id: "pre", monto: 110_000 }], "pre", 110_000)).toBeNull();
    expect(errorPrepagado([{ medio_pago_id: "pre", monto: 120_000 }], "pre", 110_000)).toMatch(/no puede ser más/);
    expect(errorPrepagado([{ medio_pago_id: "efe", monto: 120_000 }], "pre", 0)).toBeNull();
    expect(errorPrepagado([{ medio_pago_id: "pre", monto: 1 }], null, 0)).toBeNull();
  });
  it("el servidor rechaza una venta normal pagada con PREPAGADO", async () => {
    const r = await crearVenta(ctx("2026-12-20"), {
      lineas: [{ tipo_visitante_id: "t-coomeva", cantidad: 1, tipo_linea: "pago", escaneado: true }],
      pagos: [{ medio_pago_id: "m-pre", monto: 45_000 }],
    });
    // BONO COOMEVA no está marcado prepagado en este mock: PREPAGADO no lo puede cubrir.
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/PREPAGADO/);
  });
});

describe("revisión · corrección con bonos viejos retirados (5)", () => {
  it("detecta los tipos viejos retirados de una venta", () => {
    const t = [{ codigo: "bono_comfamiliar", nombre: "BONO COMFAMILIAR" }, { codigo: "adulto", nombre: "ADULTO" }];
    expect(bonosViejosRetiradosEn(t, "2026-12-31")).toEqual([]);
    expect(bonosViejosRetiradosEn(t, "2027-01-01")).toEqual(["BONO COMFAMILIAR"]);
  });
  it("un tipo viejo desactivado (carga del saldo 2026) se retira antes del corte; otros inactivos no", () => {
    expect(bonoViejoRetirado("bono_comfamiliar", "2026-12-22", false)).toBe(true);
    expect(bonoViejoRetirado("bono_comfamiliar", "2026-12-22", true)).toBe(false);
    expect(bonoViejoRetirado("adulto", "2026-12-22", false)).toBe(false);
    const t = [{ codigo: "bono_coomeva", nombre: "BONO COOMEVA", activo: false }, { codigo: "nino", nombre: "NIÑO", activo: false }];
    expect(bonosViejosRetiradosEn(t, "2026-12-22")).toEqual(["BONO COOMEVA"]);
  });
  it("el servidor no deja corregirla desde el 1-ene-2027", async () => {
    const r = await crearVenta(ctx("2027-01-01"), { lineas: [{ tipo_visitante_id: "t-web", cantidad: 1, tipo_linea: "pago", escaneado: true }], pagos: [{ medio_pago_id: "x", monto: 45_000 }] }, { ventaId: "v", motivo: "M" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Solo se puede anular/);
  });
});

describe("revisión · flujo de caja (3)", () => {
  it("aparta del PREPAGADO solo lo de los bonos empresariales; Página Web y el resto quedan", () => {
    const e = entradasTaquilla([
      { dia: "2027-03-01", medio: "EFECTIVO", codigo: "efectivo", monto: 120_000 },
      { dia: "2027-03-01", medio: "PREPAGADO", codigo: "prepagado", monto: 225_000 },
      { dia: "2027-03-01", medio: "CRÉDITO", codigo: "por_cobrar", monto: 50_000 },
      { dia: "2027-03-02", medio: "PREPAGADO", codigo: "prepagado", monto: 110_000 },
    ], [{ dia: "2027-03-01", monto: 165_000 }, { dia: "2027-03-02", monto: 110_000 }]);
    expect(e).toEqual([
      { fecha: "2027-03-01", concepto: "Taquilla · EFECTIVO", valor: 120_000 },
      { fecha: "2027-03-01", concepto: "Taquilla · PREPAGADO", valor: 60_000 },
    ]);
  });
});
