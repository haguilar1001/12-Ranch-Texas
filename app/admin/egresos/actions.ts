"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { validarClase } from "@/lib/caja/clase-egreso";

/** Clasifica (o corrige) un egreso de caja: qué es y, si es gasto, su rubro. Supervisor. */
export async function clasificarEgresoCaja(id: string, clase: string, rubroId: string | null): Promise<{ ok: boolean; error?: string }> {
  const s = await obtenerSesion();
  if (!s || !tieneRol(s.rol, "supervisor")) return { ok: false, error: "Necesitas rol de supervisor." };
  const v = validarClase(clase, rubroId);
  if (!v.ok) return v;
  const m = await prisma.movimientoCaja.findUnique({ where: { id } });
  if (!m || m.tipo !== "egreso") return { ok: false, error: "Ese egreso de caja no existe." };
  if (v.rubroId && !(await prisma.rubroGasto.findFirst({ where: { id: v.rubroId, activo: true } }))) return { ok: false, error: "Ese rubro no existe o está inactivo." };
  await prisma.movimientoCaja.update({
    where: { id },
    data: { clase_egreso: v.clase, rubro_gasto_id: v.rubroId, clasificado_por: s.id, clasificado_en: new Date(), actualizado_por: s.id },
  });
  await registrarAuditoria({
    usuario_id: s.id, entidad: "movimiento_caja", entidad_id: id, accion: "clasificar_egreso",
    datos_antes: { clase: m.clase_egreso, rubro: m.rubro_gasto_id }, datos_despues: { clase: v.clase, rubro: v.rubroId, concepto: m.concepto, monto: m.monto },
  });
  ["/admin/egresos", "/admin/egresos/caja", "/admin/reportes/estado-resultados", "/"].forEach((r) => revalidatePath(r));
  return { ok: true };
}
