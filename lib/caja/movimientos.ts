import { prisma } from "../db";
import { bloquear } from "./turno";
import { validarClase, type ClaseEgreso } from "./clase-egreso";

export interface EntradaMovimiento {
  tipo: "ingreso" | "egreso";
  monto: number;
  concepto: string;
  /** Egreso: a quién se le entrega la plata (lista de beneficiarios). Obligatorio en egresos. */
  beneficiarioId?: string | null;
  /** Ingreso: de quién se recibió, texto libre y opcional. */
  tercero?: string | null;
  /** Egreso: qué es (recaudo, gasto, devolución, otro). Obligatorio en egresos. */
  claseEgreso?: ClaseEgreso | string | null;
  /** Egreso de clase gasto: el rubro con que entra al estado de resultados. */
  rubroId?: string | null;
}

/** Reglas del movimiento, sin BD. Devuelve el error o null. */
export function validarMovimiento(e: EntradaMovimiento): string | null {
  if (e.tipo !== "ingreso" && e.tipo !== "egreso") return "Tipo de movimiento inválido.";
  if (!Number.isInteger(e.monto) || e.monto <= 0) return "Monto inválido.";
  if (!e.concepto?.trim()) return "Indica el concepto.";
  // La plata que sale del cajón tiene que tener quién la recibió: es lo que firma en el comprobante.
  if (e.tipo === "egreso" && !e.beneficiarioId) return "Elige a quién se le entrega la plata.";
  if (e.tipo === "egreso") {
    const c = validarClase(e.claseEgreso, e.rubroId);
    if (!c.ok) return c.error;
  }
  return null;
}

/**
 * Crea un movimiento manual de caja (ingreso o egreso) con el consecutivo de su comprobante,
 * uno por tipo. El candado evita que dos cajas saquen el mismo número al mismo tiempo; el
 * índice único (tipo, numero) de la base es la segunda barrera.
 */
export async function crearMovimientoCaja(
  entrada: EntradaMovimiento & { turnoId: string; medioPagoId?: string | null; por: string },
): Promise<{ ok: true; id: string; numero: number } | { ok: false; error: string }> {
  const error = validarMovimiento(entrada);
  if (error) return { ok: false, error };

  // En un egreso el nombre sale del beneficiario (activo), no de lo que escriba el cajero.
  let tercero = entrada.tipo === "ingreso" ? entrada.tercero?.trim() || null : null;
  let beneficiarioId: string | null = null;
  const clase = entrada.tipo === "egreso" ? validarClase(entrada.claseEgreso, entrada.rubroId) : null;
  if (clase && !clase.ok) return { ok: false, error: clase.error };
  if (clase?.ok && clase.rubroId) {
    const r = await prisma.rubroGasto.findUnique({ where: { id: clase.rubroId } });
    if (!r || !r.activo) return { ok: false, error: "Ese rubro no existe o está inactivo." };
  }
  if (entrada.tipo === "egreso") {
    const b = await prisma.beneficiarioCaja.findUnique({ where: { id: entrada.beneficiarioId! } });
    if (!b || !b.activo) return { ok: false, error: "Ese beneficiario no existe o está inactivo." };
    beneficiarioId = b.id;
    tercero = b.nombre;
  }

  const m = await prisma.$transaction(async (tx) => {
    await bloquear(tx, `movimiento:${entrada.tipo}`);
    const ultimo = await tx.movimientoCaja.aggregate({ where: { tipo: entrada.tipo }, _max: { numero: true } });
    return tx.movimientoCaja.create({
      data: {
        turno_id: entrada.turnoId,
        tipo: entrada.tipo,
        numero: (ultimo._max.numero ?? 0) + 1,
        monto: entrada.monto,
        concepto: entrada.concepto.trim(),
        tercero,
        beneficiario_id: beneficiarioId,
        medio_pago_id: entrada.medioPagoId ?? null,
        clase_egreso: clase?.ok ? clase.clase : null,
        rubro_gasto_id: clase?.ok ? clase.rubroId : null,
        clasificado_por: clase?.ok ? entrada.por : null,
        clasificado_en: clase?.ok ? new Date() : null,
        creado_por: entrada.por,
      },
    });
  });
  return { ok: true, id: m.id, numero: m.numero! };
}
