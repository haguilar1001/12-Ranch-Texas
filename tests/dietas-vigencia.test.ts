import { describe, it, expect } from "vitest";
import { racionVigenteEn, filtroVigencia, diaComoFecha, sumarDias, mananaBogota, suplementoAplicaEnTurno } from "../lib/animales/vigencia";
import { agruparPlanilla, filtrarDestinos, categoriasDelCuadro, type FilaCuadro } from "../lib/animales/planilla-cuadro";
import {
  cierreDeRacion, planearCambioCelda, valorPorCabezaDia, cantidadParaGuardar, parseNumero, totalColumnaBase,
  esRecintoExterno, unidadInicialColumna, OBS_REEMPLAZADA, type CambioCelda,
} from "../lib/animales/dietas";
import { errorFechaFinSuplemento, esMotivoExtra } from "../lib/animales/fuera-dieta";
import type { AlimentoUnidad } from "../lib/animales/unidades";
import { resolverReal, claveRegistro, teoricoEnFranja, aValorPlanilla, estadoEntrega, type RacionPlanilla } from "../lib/animales/planilla";

const PACA: AlimentoUnidad = { unidad_medida: "paca", equivalencia_g: 20_000, costo_unitario: 30_000, consumo_en_unidad_compra: true };
const KG: AlimentoUnidad = { unidad_medida: "kg", equivalencia_g: 1_000, costo_unitario: 5_000 };
const BULTO: AlimentoUnidad = { unidad_medida: "bulto", equivalencia_g: 40_000, costo_unitario: 110_000 };

describe("vigencia de raciones", () => {
  const r = (desde: string | null, hasta: string | null, activo = true) => ({
    activo,
    vigente_desde: desde ? diaComoFecha(desde) : null,
    vigente_hasta: hasta ? diaComoFecha(hasta) : null,
  });

  it("las raciones de siempre (vigencias null) aplican cualquier día", () => {
    expect(racionVigenteEn(r(null, null), "2026-12-15")).toBe(true);
  });
  it("una inactiva nunca aplica", () => {
    expect(racionVigenteEn(r(null, null, false), "2026-12-15")).toBe(false);
  });
  it("desde y hasta son inclusivos, por día de Bogotá", () => {
    const x = r("2026-12-10", "2026-12-20");
    expect(racionVigenteEn(x, "2026-12-09")).toBe(false);
    expect(racionVigenteEn(x, "2026-12-10")).toBe(true);
    expect(racionVigenteEn(x, "2026-12-20")).toBe(true);
    expect(racionVigenteEn(x, "2026-12-21")).toBe(false);
  });
  it("solo desde / solo hasta", () => {
    expect(racionVigenteEn(r("2026-12-16", null), "2026-12-15")).toBe(false);
    expect(racionVigenteEn(r(null, "2026-12-14"), "2026-12-15")).toBe(false);
    expect(racionVigenteEn(r(null, "2026-12-15"), "2026-12-15")).toBe(true);
  });
  it("el filtro de Prisma cubre el día completo de Bogotá", () => {
    const f = filtroVigencia("2026-12-15");
    expect(f.activo).toBe(true);
    const [d, h] = f.AND;
    expect((d.OR[1] as { vigente_desde: { lte: Date } }).vigente_desde.lte.toISOString()).toBe("2026-12-16T04:59:59.999Z");
    expect((h.OR[1] as { vigente_hasta: { gte: Date } }).vigente_hasta.gte.toISOString()).toBe("2026-12-15T05:00:00.000Z");
  });
  it("sumarDias y mañana (Bogotá, no UTC)", () => {
    expect(sumarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(sumarDias("2026-03-01", -1)).toBe("2026-02-28");
    // 22:00 en Bogotá del 14 ya es el 15 en UTC: mañana sigue siendo el 15.
    expect(mananaBogota(new Date("2026-12-15T03:00:00Z"))).toBe("2026-12-15");
  });
});

describe("planilla en cuadro", () => {
  const f = (destino_key: string, destino: string, categoria: string, alimento_id: string, alimento: string, valor: number, extra: Partial<FilaCuadro> = {}): FilaCuadro => ({
    racion_id: `${destino_key}-${alimento_id}`, destino_key, destino, categoria, alimento_id, alimento, unidad: "kg", teoricoValor: valor, ...extra,
  });
  const filas = [
    f("c10", "CABALLO 10", "EQUINOS", "heno", "HENO", 1),
    f("c2", "CABALLO 2", "EQUINOS", "heno", "HENO", 0.5),
    f("c2", "CABALLO 2", "EQUINOS", "alf", "ALFALFA", 0.3),
    f("c2", "CABALLO 2", "EQUINOS", "alf", "ALFALFA", 0.1, { racion_id: "extra" }),
    f("v1", "VACA 1", "BOVINOS", "sal", "SAL", 2),
  ];

  it("una fila por destino, orden natural (2 antes que 10) y una columna por alimento", () => {
    const { columnas, destinos } = agruparPlanilla(filas);
    expect(destinos.map((d) => d.destino)).toEqual(["CABALLO 2", "CABALLO 10", "VACA 1"]);
    expect(columnas.map((c) => c.alimento)).toEqual(["ALFALFA", "HENO", "SAL"]);
  });
  it("totales teóricos por alimento sin ruido de decimales", () => {
    const { columnas } = agruparPlanilla(filas);
    expect(columnas.find((c) => c.alimento_id === "alf")!.totalTeorico).toBe(0.4);
    expect(columnas.find((c) => c.alimento_id === "heno")!.totalTeorico).toBe(1.5);
  });
  it("dieta + suplemento del mismo alimento quedan en la misma celda", () => {
    const { destinos } = agruparPlanilla(filas);
    expect(destinos[0].celdas["alf"]).toHaveLength(2);
    expect(destinos[2].celdas["heno"]).toBeUndefined(); // sin ración = celda gris
  });
  it("filtra por categoría y por nombre sin tildes ni mayúsculas", () => {
    const { destinos } = agruparPlanilla(filas);
    expect(categoriasDelCuadro(destinos)).toEqual(["BOVINOS", "EQUINOS"]);
    expect(filtrarDestinos(destinos, { categoria: "EQUINOS", busca: "" })).toHaveLength(2);
    expect(filtrarDestinos(destinos, { categoria: "", busca: "caballo 1" }).map((d) => d.destino)).toEqual(["CABALLO 10"]);
    expect(filtrarDestinos(destinos, { categoria: "BOVINOS", busca: "caballo" })).toHaveLength(0);
  });
});

describe("cuadro de dietas: conversiones", () => {
  it("parseNumero: punto + 3 dígitos sin coma son miles; lo demás, decimales", () => {
    expect(parseNumero("1.500")).toBe(1500);
    expect(parseNumero("1.500.000")).toBe(1_500_000);
    expect(parseNumero("1,5")).toBe(1.5);
    expect(parseNumero("0.5")).toBe(0.5);
    expect(parseNumero("1.5")).toBe(1.5);
    expect(parseNumero("2.25")).toBe(2.25);
    expect(parseNumero("1500")).toBe(1500);
  });
  it("parseNumero acepta coma y punto", () => {
    expect(parseNumero("0,5")).toBe(0.5);
    expect(parseNumero("1.500,5")).toBe(1500.5);
    expect(parseNumero("")).toBeNull();
    expect(parseNumero("abc")).toBeNull();
  });
  it("por cabeza y por día respeta modo y frecuencia", () => {
    // 2 pacas diarias a UN caballo
    expect(valorPorCabezaDia({ cantidad: 2, unidad: "paca", modo: "individual", frecuencia: "diaria" }, 1, PACA, "paca")).toBe(2);
    // 14 pacas a la semana al lote de 14 minis = 1/7 paca por cabeza por día
    expect(valorPorCabezaDia({ cantidad: 14, unidad: "paca", modo: "grupal", frecuencia: "semanal" }, 14, PACA, "paca")).toBeCloseTo(0.143, 3);
    // 500 g en una columna de kg
    expect(valorPorCabezaDia({ cantidad: 500, unidad: "g", modo: "individual", frecuencia: "diaria" }, 1, KG, "kg")).toBe(0.5);
  });
  it("decimales se guardan como gramos enteros", () => {
    expect(cantidadParaGuardar(3, "kg", KG)).toEqual({ cantidad: 3000, unidad: "g" });
    expect(cantidadParaGuardar(1, "paca", PACA)).toEqual({ cantidad: 20_000, unidad: "g" }); // siempre en g, diaria
    expect(cantidadParaGuardar(3000, "g", BULTO)).toEqual({ cantidad: 3000, unidad: "g" });
    expect(cantidadParaGuardar(0.5, "kg", KG)).toEqual({ cantidad: 500, unidad: "g" });
    expect(cantidadParaGuardar(0.5, "paca", PACA)).toEqual({ cantidad: 10_000, unidad: "g" });
    expect(cantidadParaGuardar(0, "kg", KG)).toBeNull();
  });
  it("YOPAL (externo) se reconoce sin importar mayúsculas", () => {
    expect(esRecintoExterno("externo")).toBe(true);
    expect(esRecintoExterno(" Externo ")).toBe(true);
    expect(esRecintoExterno("establo")).toBe(false);
    expect(esRecintoExterno(null)).toBe(false);
  });
  it("la unidad de la columna sale de la regla: g, o paca para el heno", () => {
    expect(unidadInicialColumna(KG)).toBe("g");
    expect(unidadInicialColumna(BULTO)).toBe("g");
    expect(unidadInicialColumna(PACA)).toBe("paca");
  });
  it("el total del pie sale del consumo diario × cabezas", () => {
    // 3 caballos con 2, 2 y 1 paca + un grupo de 14 minis con 0,5 por cabeza = 12 pacas
    const total = totalColumnaBase([
      { cabezas: 1, valor: "2" }, { cabezas: 1, valor: "2" }, { cabezas: 1, valor: "1" }, { cabezas: 14, valor: "0,5" }, { cabezas: 1, valor: "" },
    ], "paca", PACA);
    expect(total).toBe(12 * 20_000);
  });
});

describe("cuadro de dietas: cerrar y crear raciones", () => {
  const base = {
    alimento: PACA, unidadColumna: "paca", consumoLibre: false, desde: "2026-12-15",
  };
  const vieja = { id: "r1", vigente_desde: null, horario: null, observaciones: "OBS" };

  it("cambio hacia mañana: la vieja se cierra con vigente_hasta y NO se apaga; se crea la nueva", () => {
    const p = planearCambioCelda({ ...base, existentes: [vieja], valorActual: 2, valorNuevo: "3" }) as CambioCelda;
    expect(p.cerrar).toEqual([{ id: "r1", vigente_hasta: "2026-12-14" }]);
    expect(p.crear).toEqual({ cantidad: 60_000, unidad: "g", horario: null, observaciones: "OBS" });
  });
  it("cambio que rige desde hoy: la vieja termina ayer, sin tocar `activo`", () => {
    const p = planearCambioCelda({ ...base, desde: "2026-12-14", existentes: [vieja], valorActual: 2, valorNuevo: "3" }) as CambioCelda;
    expect(p.cerrar).toEqual([{ id: "r1", vigente_hasta: "2026-12-13" }]);
    expect(p.cerrar[0]).not.toHaveProperty("activo");
  });
  it("celda vaciada o en 0: solo cierra, no crea", () => {
    for (const v of ["", "0", "  "]) {
      const p = planearCambioCelda({ ...base, existentes: [vieja], valorActual: 2, valorNuevo: v }) as CambioCelda;
      expect(p.crear).toBeNull();
      expect(p.cerrar).toHaveLength(1);
    }
  });
  it("celda nueva (no había ración): solo crea", () => {
    const p = planearCambioCelda({ ...base, existentes: [], valorActual: null, valorNuevo: "1,5" }) as CambioCelda;
    expect(p.cerrar).toEqual([]);
    expect(p.crear).toMatchObject({ cantidad: 30_000, unidad: "g" });
  });
  it("sin cambio real no hace nada", () => {
    expect(planearCambioCelda({ ...base, existentes: [vieja], valorActual: 2, valorNuevo: "2" })).toBeNull();
    expect(planearCambioCelda({ ...base, existentes: [], valorActual: null, valorNuevo: "" })).toBeNull();
  });
  it("una ración programada desde esa fecha nunca llega a aplicar y queda anotada", () => {
    const p = planearCambioCelda({ ...base, existentes: [{ ...vieja, vigente_desde: "2026-12-15" }], valorActual: 2, valorNuevo: "4" }) as CambioCelda;
    expect(p.cerrar[0]).toEqual({ id: "r1", vigente_hasta: "2026-12-14", observaciones: `OBS · ${OBS_REEMPLAZADA}` });
    expect(cierreDeRacion("2026-12-15", "2026-12-15")).toEqual({ vigente_hasta: "2026-12-14", reemplazada: true });
  });
  it("las programadas para DESPUÉS de la fecha también se cierran (vigente_desde − 1 día)", () => {
    const futura = { id: "f1", vigente_desde: "2026-12-20", horario: null, observaciones: null };
    const p = planearCambioCelda({ ...base, existentes: [vieja], futuras: [futura], valorActual: 2, valorNuevo: "3" }) as CambioCelda;
    expect(p.cerrar).toEqual([
      { id: "r1", vigente_hasta: "2026-12-14" },
      { id: "f1", vigente_hasta: "2026-12-19", observaciones: OBS_REEMPLAZADA },
    ]);
    // Aunque la celda hoy se vea vacía, cambiarla cierra la futura.
    const solo = planearCambioCelda({ ...base, existentes: [], futuras: [futura], valorActual: null, valorNuevo: "3" }) as CambioCelda;
    expect(solo.cerrar.map((c) => c.id)).toEqual(["f1"]);
    expect(solo.crear).not.toBeNull();
  });
  it("duplicados de la misma celda se cierran todos y queda una sola ración", () => {
    const p = planearCambioCelda({ ...base, existentes: [vieja, { ...vieja, id: "r2" }], valorActual: 4, valorNuevo: "4" }) as CambioCelda;
    expect(p.cerrar.map((c) => c.id)).toEqual(["r1", "r2"]);
    expect(p.crear?.cantidad).toBe(80_000);
  });
  it("el consumo libre conserva la marca; una celda nueva libre la lleva", () => {
    const libre = planearCambioCelda({ ...base, alimento: KG, unidadColumna: "g", consumoLibre: true, existentes: [{ ...vieja, horario: "CONSUMO LIBRE" }], valorActual: 30, valorNuevo: "40" }) as CambioCelda;
    expect(libre.crear?.horario).toBe("CONSUMO LIBRE");
    const nueva = planearCambioCelda({ ...base, alimento: KG, unidadColumna: "g", consumoLibre: true, existentes: [], valorActual: null, valorNuevo: "40" }) as CambioCelda;
    expect(nueva.crear?.horario).toBe("CONSUMO LIBRE");
  });
  it("un texto que no es número da error", () => {
    expect(planearCambioCelda({ ...base, existentes: [vieja], valorActual: 2, valorNuevo: "dos" })).toHaveProperty("error");
    expect(planearCambioCelda({ ...base, existentes: [vieja], valorActual: 2, valorNuevo: "-1" })).toHaveProperty("error");
  });
});

describe("fuera de dieta", () => {
  it("la fecha fin del suplemento: obligatoria, no pasada, con tope", () => {
    expect(errorFechaFinSuplemento(null, "2026-12-14")).toMatch(/hasta qué fecha/);
    expect(errorFechaFinSuplemento("2026-12-13", "2026-12-14")).toMatch(/anterior a hoy/);
    expect(errorFechaFinSuplemento("2026-12-14", "2026-12-14")).toBeNull();
    expect(errorFechaFinSuplemento("2028-01-01", "2026-12-14")).toMatch(/máximo/);
  });
  it("el motivo debe ser de la lista", () => {
    expect(esMotivoExtra("enfermedad")).toBe(true);
    expect(esMotivoExtra("antojo")).toBe(false);
    expect(esMotivoExtra("")).toBe(false);
  });
});

describe("planilla: redondeo y cruce de lo registrado", () => {
  const equinos = (alimento: AlimentoUnidad, cantidad: number, unidad: string): RacionPlanilla => ({
    id: "r", destino: "CABALLO 1", categoria: "EQUINOS", cabezas: 1, cantidad, unidad, modo: "individual", frecuencia: "diaria", horario: null,
    alimento: { ...alimento, id: "a", nombre: "X" },
  });

  it("1 paca/día a un equino: aceptar lo sugerido es 'realizada' con el teórico exacto", () => {
    const r = equinos(PACA, 1, "paca");
    const teorico = teoricoEnFranja(r, "07:00")!; // 20000 g / 3 turnos
    expect(teorico).toBe(6667);
    const res = resolverReal(aValorPlanilla(teorico, PACA), teorico, PACA)!;
    expect(res).toEqual({ real: 6667, estado: "realizada" });
  });
  it("1 kg/día de alfalfa a un equino: aceptar lo sugerido es 'realizada' con 333 g exactos", () => {
    const r = equinos(KG, 1000, "g");
    const teorico = teoricoEnFranja(r, "12:00")!;
    expect(teorico).toBe(333);
    expect(resolverReal(aValorPlanilla(teorico, KG), teorico, KG)).toEqual({ real: 333, estado: "realizada" });
  });
  it("escribir otra cantidad sigue contando: menos es parcial, 0 es omitida, más es realizada", () => {
    expect(resolverReal("0,2", 6667, PACA)).toMatchObject({ real: 4000, estado: "parcial" });
    expect(resolverReal("0", 6667, PACA)).toMatchObject({ real: 0, estado: "omitida" });
    expect(resolverReal("0,5", 6667, PACA)).toMatchObject({ real: 10000, estado: "realizada" });
    expect(resolverReal("abc", 6667, PACA)).toBeNull();
  });
  it("el margen es la precisión de la planilla, no más", () => {
    expect(estadoEntrega(6600, 6667, 100)).toBe("realizada");
    expect(estadoEntrega(6500, 6667, 100)).toBe("parcial");
    expect(estadoEntrega(6666, 6667)).toBe("parcial");
  });
  it("lo registrado se cruza por destino + alimento + turno + tipo, no por ración", () => {
    const base = { animal_id: "a1", categoria_animal_id: null, alimento_id: "heno", franja: "07:00", suplemento: false };
    expect(claveRegistro(base)).toBe(claveRegistro({ ...base })); // otra ración del mismo destino: misma clave
    expect(claveRegistro(base)).not.toBe(claveRegistro({ ...base, suplemento: true }));
    expect(claveRegistro(base)).not.toBe(claveRegistro({ ...base, franja: "12:00" }));
    expect(claveRegistro(base)).not.toBe(claveRegistro({ ...base, alimento_id: "sal" }));
    expect(claveRegistro({ ...base, animal_id: null, categoria_animal_id: "c1" })).toBe("cat:c1|heno|07:00|dieta");
  });
  it("un suplemento creado hoy a las 9 no sale en el turno de las 7 pero sí en los siguientes", () => {
    const creado = new Date("2026-12-14T14:00:00Z"); // 9:00 a. m. Bogotá
    expect(suplementoAplicaEnTurno(creado, "2026-12-14", "07:00")).toBe(false);
    expect(suplementoAplicaEnTurno(creado, "2026-12-14", "12:00")).toBe(true);
    expect(suplementoAplicaEnTurno(creado, "2026-12-14", "16:00")).toBe(true);
    expect(suplementoAplicaEnTurno(creado, "2026-12-15", "07:00")).toBe(true);
  });
});
