"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { totalGasto } from "@/lib/gastos/calculo";
import { fechaBogota, fechaAMD } from "@/lib/tiempo";
import { registrarPagoTx } from "@/lib/cxp/pagar-bd";

export interface ResultadoGasto {
  ok: boolean;
  error?: string;
}

export interface EntradaGasto {
  rubro_gasto_id: string;
  proveedor_nombre?: string;
  proveedor_nit?: string;
  descripcion: string;
  fecha_gasto: string; // yyyy-mm-dd
  base_gravable: number;
  iva: number;
  retefuente: number;
  reteica: number;
  otras_retenciones: number;
  medio_pago_id?: string | null;
  estado: "pendiente" | "pagado";
  soporte_archivo?: string; // URL/referencia del soporte
  /** Dónde se consume (área de trabajo). */
  area_id?: string | null;
  /** Empleado que pidió la compra. */
  solicitante_id?: string | null;
  numero_factura?: string;
  /** yyyy-mm-dd; sin fecha vence el mismo día (contado). */
  fecha_vencimiento?: string;
  concepto_retefuente_id?: string | null;
  concepto_reteica_id?: string | null;
  /** Pagada de contado desde esta cuenta de tesorería (crea el egreso allá). */
  cuenta_pago_id?: string | null;
}

export async function crearGasto(e: EntradaGasto): Promise<ResultadoGasto> {
  const s = await obtenerSesion();
  if (!s) return { ok: false, error: "Sesión expirada." };
  if (!tieneRol(s.rol, "supervisor")) return { ok: false, error: "No autorizado para registrar gastos." };
  if (!e.rubro_gasto_id) return { ok: false, error: "Selecciona el rubro." };
  if (!e.descripcion?.trim()) return { ok: false, error: "Ingresa la descripción." };
  if (!e.fecha_gasto) return { ok: false, error: "Ingresa la fecha." };
  if (!Number.isInteger(e.base_gravable) || e.base_gravable < 0) return { ok: false, error: "Base inválida." };

  const area_id = e.area_id || null;
  const solicitante_id = e.solicitante_id || null;
  if (area_id && !(await prisma.areaTrabajo.findFirst({ where: { id: area_id, activo: true } }))) {
    return { ok: false, error: "El área no existe o está inactiva." };
  }
  if (solicitante_id && !(await prisma.empleado.findFirst({ where: { id: solicitante_id, activo: true } }))) {
    return { ok: false, error: "El empleado que pidió no existe o está inactivo." };
  }

  const FECHA = /^\d{4}-\d{2}-\d{2}$/;
  if (e.fecha_vencimiento && (!FECHA.test(e.fecha_vencimiento) || e.fecha_vencimiento < e.fecha_gasto)) {
    return { ok: false, error: "El vencimiento no puede ser antes de la fecha de la factura." };
  }
  if ([e.iva, e.retefuente, e.reteica, e.otras_retenciones].some((v) => !Number.isInteger(v ?? 0) || (v ?? 0) < 0)) return { ok: false, error: "Valores inválidos." };
  const total = totalGasto(e);
  if (total <= 0) return { ok: false, error: "El total a pagar debe ser mayor que cero." };

  // Pago de contado desde tesorería.
  const cuenta = e.estado === "pagado" && e.cuenta_pago_id ? await prisma.cuentaTesoreria.findUnique({ where: { id: e.cuenta_pago_id } }) : null;
  if (e.cuenta_pago_id && e.estado === "pagado") {
    if (!cuenta?.activo) return { ok: false, error: "La cuenta de pago no existe o está inactiva." };
    if (e.fecha_gasto > fechaBogota()) return { ok: false, error: "Una factura pagada no puede tener fecha futura." };
    if (e.fecha_gasto < cuenta.fecha_inicial.toISOString().slice(0, 10)) return { ok: false, error: `La cuenta ${cuenta.nombre} lleva saldo desde el ${fechaAMD(cuenta.fecha_inicial.toISOString().slice(0, 10))}.` };
  }

  let proveedor_id: string | null = null;
  let proveedor_nombre = "";
  if (e.proveedor_nombre?.trim()) {
    const nombre = e.proveedor_nombre.trim().toUpperCase();
    proveedor_nombre = nombre;
    const existente = await prisma.proveedor.findFirst({ where: { nombre } });
    proveedor_id = existente
      ? existente.id
      : (await prisma.proveedor.create({ data: { nombre, nit_cedula: e.proveedor_nit?.trim() || null, concepto_retencion_id: e.concepto_retefuente_id || null, creado_por: s.id } })).id;
    // El concepto de retención escogido queda como el del proveedor si no tenía.
    if (existente && !existente.concepto_retencion_id && e.concepto_retefuente_id) {
      await prisma.proveedor.update({ where: { id: existente.id }, data: { concepto_retencion_id: e.concepto_retefuente_id, actualizado_por: s.id } });
    }
  }

  const g = await prisma.$transaction(async (tx) => {
  const creado = await tx.gasto.create({
    data: {
      rubro_gasto_id: e.rubro_gasto_id,
      proveedor_id,
      descripcion: e.descripcion.trim(),
      fecha_gasto: new Date(`${e.fecha_gasto}T12:00:00-05:00`),
      base_gravable: e.base_gravable,
      iva: e.iva || 0,
      retefuente: e.retefuente || 0,
      reteica: e.reteica || 0,
      otras_retenciones: e.otras_retenciones || 0,
      total,
      // Con cuenta de tesorería, el pago la deja "pagado" (registrarPagoTx); si no, como antes.
      estado: cuenta ? "pendiente" : e.estado,
      medio_pago_id: e.estado === "pagado" && !cuenta ? e.medio_pago_id ?? null : null,
      pagado_en: e.estado === "pagado" && !cuenta ? new Date() : null,
      numero_factura: e.numero_factura?.trim() || null,
      fecha_vencimiento: e.estado === "pendiente" ? new Date(`${e.fecha_vencimiento || e.fecha_gasto}T00:00:00Z`) : null,
      concepto_retefuente_id: e.retefuente ? e.concepto_retefuente_id || null : null,
      concepto_reteica_id: e.reteica ? e.concepto_reteica_id || null : null,
      soporte_archivo: e.soporte_archivo?.trim() || null,
      area_id,
      solicitante_id,
      creado_por: s.id,
    },
  });
  if (cuenta) {
    await registrarPagoTx(tx, {
      gastoId: creado.id, cuentaId: cuenta.id, fecha: e.fecha_gasto, valor: total, usuarioId: s.id, saldoAntes: total,
      proveedor: proveedor_nombre, descripcion: e.descripcion.trim(), numero: e.numero_factura?.trim() || null,
    });
  }
  return creado;
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "gasto", entidad_id: g.id, accion: "crear", datos_despues: { total, estado: e.estado, cuenta: cuenta?.nombre ?? null } });

  ["/admin/gastos", "/admin/cxp", "/admin/egresos", "/admin/tesoreria"].forEach((r) => revalidatePath(r));
  return { ok: true };
}

export async function marcarPagado(gastoId: string, medio_pago_id: string): Promise<ResultadoGasto> {
  const s = await obtenerSesion();
  if (!s || !tieneRol(s.rol, "supervisor")) return { ok: false, error: "No autorizado." };
  await prisma.gasto.update({ where: { id: gastoId }, data: { estado: "pagado", pagado_en: new Date(), medio_pago_id, actualizado_por: s.id } });
  revalidatePath("/admin/gastos");
  return { ok: true };
}

export async function anularGasto(gastoId: string, motivo: string): Promise<ResultadoGasto> {
  const s = await obtenerSesion();
  if (!s || !tieneRol(s.rol, "supervisor")) return { ok: false, error: "No autorizado." };
  if (!motivo?.trim()) return { ok: false, error: "Indica el motivo." };
  await prisma.gasto.update({ where: { id: gastoId }, data: { estado: "anulado", actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "gasto", entidad_id: gastoId, accion: "anular", datos_despues: { motivo: motivo.trim() } });
  revalidatePath("/admin/gastos");
  return { ok: true };
}
