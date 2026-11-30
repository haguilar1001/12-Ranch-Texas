// Qué es un egreso de caja. La mayoría NO son gastos: son el efectivo que se recoge de la caja y se
// lleva a la oficina ("recaudo"). Solo los de clase "gasto" entran al estado de resultados, con su
// rubro; las devoluciones a clientes restan de las ventas. Lógica PURA.

export const CLASES_EGRESO = ["recaudo", "gasto", "devolucion", "otro"] as const;
export type ClaseEgreso = (typeof CLASES_EGRESO)[number];

export const ETIQUETA_CLASE: Record<ClaseEgreso, string> = {
  recaudo: "Entrega de efectivo (recaudo)",
  gasto: "Gasto (compra o pago)",
  devolucion: "Devolución a un cliente",
  otro: "Otro / ajuste de caja",
};
export const AYUDA_CLASE: Record<ClaseEgreso, string> = {
  recaudo: "Plata que se saca de la caja para llevarla a la oficina o al banco. No es un gasto.",
  gasto: "Se pagó algo con plata de la caja. Entra al estado de resultados con su rubro.",
  devolucion: "Se le devolvió plata a un cliente. Resta de las ventas.",
  otro: "Corrección de un error de caja u otra salida que no es gasto.",
};

// Mismos patrones que la migración 20261130100000_clase_egreso_caja (clasificación de los viejos).
const DEVOLUCION = /(devoluci|debolucio)/i;
const RECAUDO = /(recaud|recuad|reacud|recuard|reczud|recogida|monto mara|cierre|efectivo entregad|entrego efectivo|en efectivo entrega|trasferencia|transferencia)/i;

/** Clase que se le puede suponer a un egreso por su concepto; null si no es claro. */
export function claseSugerida(concepto: string): ClaseEgreso | null {
  if (DEVOLUCION.test(concepto)) return "devolucion";
  if (RECAUDO.test(concepto)) return "recaudo";
  return null;
}

/** Un egreso de clase gasto necesita rubro; las demás clases no llevan rubro. */
export function validarClase(clase: string | null | undefined, rubroId: string | null | undefined): { ok: true; clase: ClaseEgreso; rubroId: string | null } | { ok: false; error: string } {
  if (!clase || !CLASES_EGRESO.includes(clase as ClaseEgreso)) return { ok: false, error: "Escoge qué es este egreso (recaudo, gasto, devolución u otro)." };
  if (clase === "gasto" && !rubroId) return { ok: false, error: "Un gasto necesita su rubro (en qué se gastó)." };
  return { ok: true, clase: clase as ClaseEgreso, rubroId: clase === "gasto" ? rubroId! : null };
}
