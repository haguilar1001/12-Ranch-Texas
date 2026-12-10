import { normalizarCuenta } from "@/lib/pyg/cuentas";

// Presupuesto vs. ejecutado POR CUENTA DEL PRESUPUESTO (el P&G presupuestado que se carga en
// Archivos de contabilidad). Lo ejecutado son las facturas y gastos de la app, que van por rubros;
// cada rubro de la app se suma a la cuenta del presupuesto que le corresponde. No se tocan los
// rubros ni lo registrado. Acordado con el administrador (dic-2026). PURO para probarlo.

/**
 * Cuentas que la app no puede separar (un solo rubro alimenta varias): se muestran en UNA fila.
 * Las facturas de energía no dicen si es la red o la solar; el alimento no distingue granja,
 * heno o concentrado; transporte y combustible son un solo grupo.
 */
const JUNTAS: string[][] = [
  ["ENERGIA", "ENERGIA SOLAR"],
  ["COMIDA ANIMALES GRANJA", "COMIDA CABALLOS (HENO)", "COMIDA CABALLOS CONCENTRADO"],
  ["COMBUSTIBLE", "TRANSPORTE VARIOS"],
];

/** Rubro de la app (ruta normalizada "GRUPO / HIJO", o solo "GRUPO") → cuenta del presupuesto. */
const RUBRO_A_CUENTA: Record<string, string> = {
  "NOMINA Y PRESTACIONES / SALARIOS": "NOMINA",
  "NOMINA Y PRESTACIONES / HORAS EXTRAS": "NOMINA",
  "NOMINA Y PRESTACIONES": "NOMINA",
  "NOMINA Y PRESTACIONES / PRESTACIONES": "NOMINA - OTROS",
  "NOMINA Y PRESTACIONES / PARAFISCALES": "NOMINA - OTROS",
  "NOMINA Y PRESTACIONES / AFILIACIONES": "NOMINA - OTROS",
  "NOMINA Y PRESTACIONES / ARL": "NOMINA - OTROS",
  "NOMINA Y PRESTACIONES / SEGURIDAD SOCIAL (EPS Y PENSION)": "NOMINA - OTROS",
  "NOMINA Y PRESTACIONES / DOTACION": "NOMINA - OTROS",
  "GRANJA / EXTRAS": "PERSONAL EXTRA",
  "SERVICIOS PUBLICOS / ENERGIA": "ENERGIA",
  "SERVICIOS PUBLICOS / ACUEDUCTO": "AGUA POTABLE",
  "SERVICIOS PUBLICOS / TELEFONIA": "INTERNET",
  "SERVICIOS PUBLICOS / GAS": "OTROS GASTOS",
  "SERVICIOS PUBLICOS": "OTROS GASTOS",
  "MANTENIMIENTO": "MANTENIMIENTO GENERAL PARQUE",
  "GRANJA / MANTENIMIENTO": "MANTENIMIENTO GENERAL PARQUE",
  "SEGUROS Y POLIZAS": "SEGUROS",
  "ARRIENDO Y ADMINISTRACION": "ARRIENDO PORTAL DEL RIO",
  "INSUMOS Y SUMINISTROS / CAFETERIA": "ALIMENTO PERSONAL",
  "INSUMOS Y SUMINISTROS / INSUMOS PISCINA": "INSUMO PISCINA",
  "INSUMOS Y SUMINISTROS / ASEO": "PRODUCTOS DE ASEO",
  "INSUMOS Y SUMINISTROS / PAPELERIA": "PAPELERIA Y PUBLICIDAD",
  "INSUMOS Y SUMINISTROS": "OTROS GASTOS",
  "TRANSPORTE Y COMBUSTIBLE": "COMBUSTIBLE",
  "PUBLICIDAD Y MERCADEO / PAUTA DIGITAL": "PAUTAS",
  "PUBLICIDAD Y MERCADEO": "PAUTAS",
  "COMISIONES BANCARIAS Y DE DATAFONO": "COMISIONES",
  "GRANJA / ALIMENTO DE ANIMALES": "COMIDA ANIMALES GRANJA",
  "GRANJA": "OTROS GASTOS",
  "HONORARIOS Y SERVICIOS PROFESIONALES": "HONORARIOS",
  "OTROS GASTOS": "OTROS GASTOS",
};

/**
 * Cuenta del presupuesto de un rubro de la app. `ruta`: nombres del grupo raíz al rubro, p. ej.
 * ["MANTENIMIENTO", "KARTS Y MOTOS"]. Orden: un rubro que se llama IGUAL a una cuenta va a esa
 * cuenta (así, si se crea el rubro HERRAJES, cae solo en HERRAJES); luego la tabla por ruta
 * (grupo / rubro); luego por grupo. null = la cuenta no está en el presupuesto.
 */
export function cuentaDeRubro(ruta: string[], cuentas: Set<string>): string | null {
  const n = ruta.map(normalizarCuenta);
  for (const nombre of [...n].reverse()) if (cuentas.has(nombre)) return nombre;
  const grupo = n[0];
  for (const clave of [`${grupo} / ${n.at(-1)}`, grupo]) {
    const c = RUBRO_A_CUENTA[clave];
    if (c && cuentas.has(c)) return c;
  }
  return null;
}

export interface FilaCuenta { cuenta: string; presupuesto: number; ejecutado: number; rubros: string[]; sinPresupuesto: boolean }

/**
 * Filas del cuadro: una por cuenta del presupuesto (o por cuentas juntas), en el orden del
 * presupuesto, con lo ejecutado de sus rubros; al final, los grupos de la app que gastaron y no
 * tienen cuenta en el presupuesto.
 */
export function presupuestoPorCuenta(
  lineas: { cuenta: string; valor: number }[],
  ejecutado: { ruta: string[]; valor: number }[],
): FilaCuenta[] {
  const cuentas = new Set(lineas.map((l) => normalizarCuenta(l.cuenta)));
  const filaDe = (c: string) => {
    const junta = JUNTAS.find((j) => j.includes(c));
    return junta ? junta.filter((x) => cuentas.has(x)).join(" + ") : c;
  };
  const filas = new Map<string, FilaCuenta>();
  const fila = (nombre: string) => {
    let f = filas.get(nombre);
    if (!f) { f = { cuenta: nombre, presupuesto: 0, ejecutado: 0, rubros: [], sinPresupuesto: false }; filas.set(nombre, f); }
    return f;
  };
  for (const l of lineas) fila(filaDe(normalizarCuenta(l.cuenta))).presupuesto += l.valor;
  const sinCuenta = new Map<string, FilaCuenta>();
  for (const e of ejecutado) {
    const c = cuentaDeRubro(e.ruta, cuentas);
    const etiqueta = e.ruta.join(" › ");
    let f: FilaCuenta;
    if (c) f = fila(filaDe(c));
    else {
      const g = e.ruta[0];
      f = sinCuenta.get(g) ?? { cuenta: g, presupuesto: 0, ejecutado: 0, rubros: [], sinPresupuesto: true };
      sinCuenta.set(g, f);
    }
    f.ejecutado += e.valor;
    if (!f.rubros.includes(etiqueta)) f.rubros.push(etiqueta);
  }
  return [...filas.values(), ...[...sinCuenta.values()].sort((a, b) => b.ejecutado - a.ejecutado)];
}
