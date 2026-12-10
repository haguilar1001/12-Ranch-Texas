import { normalizarCuenta } from "@/lib/pyg/cuentas";

// Equivalencia entre las CUENTAS del presupuesto (el P&G presupuestado que se carga en Archivos de
// contabilidad) y los GRUPOS de rubros de la app (con los que se registran las facturas). Con ella,
// el Reporte de gastos compara lo presupuestado contra lo registrado en la app. Acordada con el
// administrador (dic-2026): herrajes → Granja; pozas sépticas → Mantenimiento; ALIMENTO PERSONAL e
// INSUMOS PISCINA van como rubro propio (grupo con ese nombre). Si el grupo de destino no existe en
// la app, la cuenta sale como fila propia con su presupuesto. PURO para probarlo.

const G = {
  nomina: "NOMINA Y PRESTACIONES",
  servicios: "SERVICIOS PUBLICOS",
  granja: "GRANJA",
  mantenimiento: "MANTENIMIENTO",
  insumos: "INSUMOS Y SUMINISTROS",
  seguros: "SEGUROS Y POLIZAS",
  otros: "OTROS GASTOS",
  transporte: "TRANSPORTE Y COMBUSTIBLE",
  honorarios: "HONORARIOS Y SERVICIOS PROFESIONALES",
  arriendo: "ARRIENDO Y ADMINISTRACION",
  publicidad: "PUBLICIDAD Y MERCADEO",
  comisiones: "COMISIONES BANCARIAS Y DE DATAFONO",
  impuestos: "IMPUESTOS, TASAS Y CONTRIBUCIONES",
  seguridad: "SEGURIDAD Y VIGILANCIA",
  alimentoPersonal: "ALIMENTO PERSONAL",
  insumosPiscina: "INSUMOS PISCINA",
} as const;

/** Cuentas del presupuesto 2026, una por una. */
const POR_CUENTA: Record<string, string> = {
  "NOMINA": G.nomina, "NOMINA - OTROS": G.nomina, "PERSONAL EXTRA": G.nomina, "ALIMENTO PERSONAL": G.alimentoPersonal,
  "ENERGIA": G.servicios, "ENERGIA SOLAR": G.servicios, "DIRECT TV": G.servicios, "INTERNET": G.servicios,
  "AGUA POTABLE": G.servicios, "RECOLECCION DE BASURA": G.servicios, "POZAS SEPTICAS": G.mantenimiento,
  "COMIDA ANIMALES GRANJA": G.granja, "COMIDA CABALLOS (HENO)": G.granja, "COMIDA CABALLOS CONCENTRADO": G.granja, "HERRAJES": G.granja,
  "MANTENIMIENTO GENERAL PARQUE": G.mantenimiento,
  "INSUMO PISCINA": G.insumosPiscina, "INSUMOS PISCINA": G.insumosPiscina, "PRODUCTOS DE ASEO": G.insumos, "INSUMOS DE BOTIQUIN": G.insumos,
  "SEGUROS": G.seguros,
  "CAJA MENOR": G.otros, "OTROS GASTOS": G.otros, "ATENCION INVITADOS RESTAURANTE": G.otros,
  "COMBUSTIBLE": G.transporte, "TRANSPORTE VARIOS": G.transporte,
  "HONORARIOS": G.honorarios,
  "ARRIENDO PORTAL DEL RIO": G.arriendo,
  "PAUTAS": G.publicidad, "PAPELERIA Y PUBLICIDAD": G.publicidad,
  "COMISIONES": G.comisiones,
};

/** Para cuentas nuevas de otros años: por palabras de la cuenta. */
const POR_PALABRA: [RegExp, string][] = [
  [/ALIMENTO PERSONAL|ALMUERZO PERSONAL/, G.alimentoPersonal],
  [/PISCINA/, G.insumosPiscina],
  [/NOMINA|PERSONAL|SALARIO|PRESTACION|DOTACION/, G.nomina],
  [/SEPTIC/, G.mantenimiento],
  [/ENERGIA|AGUA|ACUEDUCTO|INTERNET|TELEFON|DIRECT|GAS\b|BASURA/, G.servicios],
  [/ANIMAL|CABALLO|GRANJA|HERRAJ|VETERINAR/, G.granja],
  [/MANTENIMIENTO|REPARACION/, G.mantenimiento],
  [/ASEO|BOTIQUIN|INSUMO|PAPELERIA$/, G.insumos],
  [/SEGURO|POLIZA/, G.seguros],
  [/COMBUSTIBLE|TRANSPORTE/, G.transporte],
  [/HONORARIO/, G.honorarios],
  [/ARRIENDO|ADMINISTRACION/, G.arriendo],
  [/PAUTA|PUBLICIDAD|MERCADEO/, G.publicidad],
  [/COMISION|DATAFONO/, G.comisiones],
  [/IMPUESTO|TASA|PREDIAL|INDUSTRIA Y COMERCIO/, G.impuestos],
  [/VIGILANCIA|SEGURIDAD/, G.seguridad],
  [/OTROS|CAJA MENOR|ATENCION/, G.otros],
];

/** Grupo de la app (normalizado, sin tildes) al que va una cuenta del presupuesto; null si no se sabe. */
export function grupoAppDeCuenta(cuenta: string): string | null {
  const n = normalizarCuenta(cuenta);
  return POR_CUENTA[n] ?? POR_PALABRA.find(([re]) => re.test(n))?.[1] ?? null;
}

/**
 * Presupuesto MENSUAL por grupo de la app (id del grupo), a partir de las líneas de gasto del
 * presupuesto. Las cuentas cuyo grupo no existe en la app se devuelven aparte, agrupadas por el
 * nombre del grupo que les toca (o su propia cuenta), para mostrarlas como fila propia.
 */
export function presupuestoPorGrupoApp(lineas: { cuenta: string; valor: number }[], grupos: { id: string; nombre: string }[]) {
  const idDe = new Map(grupos.map((g) => [normalizarCuenta(g.nombre), g.id]));
  const porGrupo = new Map<string, number>();
  const sinGrupo: { cuenta: string; valor: number }[] = [];
  for (const l of lineas) {
    const g = grupoAppDeCuenta(l.cuenta);
    const id = g ? idDe.get(g) : undefined;
    if (id) { porGrupo.set(id, (porGrupo.get(id) ?? 0) + l.valor); continue; }
    const nombre = g ?? normalizarCuenta(l.cuenta);
    const fila = sinGrupo.find((x) => x.cuenta === nombre);
    if (fila) fila.valor += l.valor;
    else sinGrupo.push({ cuenta: nombre, valor: l.valor });
  }
  return { porGrupo, sinGrupo };
}
