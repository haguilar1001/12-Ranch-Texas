"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { fechaBogota } from "@/lib/tiempo";
import { saldoFactura, validarPago, type EntradaPago } from "@/lib/cxp/cxp";
import { registrarPagoTx, anularPagoTx } from "@/lib/cxp/pagar-bd";

export interface Resultado { ok: boolean; error?: string }

const RUTAS = ["/admin/cxp", "/admin/cxp/programacion", "/admin/cxp/retenciones", "/admin/gastos", "/admin/egresos", "/admin/tesoreria", "/admin/tesoreria/movimientos", "/"];
const refrescar = () => RUTAS.forEach((r) => revalidatePath(r));
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const aFecha = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T00:00:00Z`);

async function sesion(rol: "supervisor" | "administrador") {
  const s = await obtenerSesion();
  return s && tieneRol(s.rol, rol) ? s : null;
}

/** Paga o abona una factura desde una cuenta de tesorería. */
export async function pagarFactura(e: EntradaPago): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const [g, c] = await Promise.all([
    prisma.gasto.findUnique({ where: { id: e.gastoId }, include: { pagos: true, proveedor: { select: { nombre: true } } } }),
    prisma.cuentaTesoreria.findUnique({ where: { id: e.cuentaId } }),
  ]);
  if (!g) return { ok: false, error: "La factura no existe." };
  if (!c?.activo) return { ok: false, error: "La cuenta no existe o está inactiva." };
  const saldo = saldoFactura({ total: g.total, estado: g.estado, pagos: g.pagos });
  const v = validarPago(e, saldo, fechaBogota(), c.fecha_inicial.toISOString().slice(0, 10));
  if (!v.ok) return v;
  const pago = await prisma.$transaction((tx) => registrarPagoTx(tx, {
    gastoId: g.id, cuentaId: c.id, fecha: v.datos.fecha, valor: v.datos.valor, referencia: v.datos.referencia, usuarioId: s.id,
    saldoAntes: saldo, proveedor: g.proveedor?.nombre ?? "", descripcion: g.descripcion, numero: g.numero_factura,
  }));
  await registrarAuditoria({ usuario_id: s.id, entidad: "pago_proveedor", entidad_id: pago.id, accion: "crear", datos_despues: { factura: g.id, cuenta: c.nombre, valor: v.datos.valor, saldo_antes: saldo } });
  refrescar();
  return { ok: true };
}

export async function anularPago(pagoId: string, motivo: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  if (!motivo?.trim() || motivo.trim().length < 3) return { ok: false, error: "Escribe el motivo." };
  const p = await prisma.$transaction((tx) => anularPagoTx(tx, pagoId, motivo.trim(), s.id));
  if (!p) return { ok: false, error: "El pago no existe o ya estaba anulado." };
  await registrarAuditoria({ usuario_id: s.id, entidad: "pago_proveedor", entidad_id: pagoId, accion: "anular", datos_antes: { valor: p.valor, factura: p.gasto_id }, datos_despues: { motivo: motivo.trim() } });
  refrescar();
  return { ok: true };
}

/** Programa (o quita de la programación) el pago de una factura: fecha y cuenta de la que saldrá. */
export async function programarPago(gastoId: string, fecha: string | null, cuentaId: string | null): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  if (fecha && !FECHA.test(fecha)) return { ok: false, error: "Fecha inválida." };
  if (fecha && fecha < fechaBogota()) return { ok: false, error: "No se puede programar en una fecha pasada." };
  if (fecha && !cuentaId) return { ok: false, error: "Escoge la cuenta de la que saldrá el pago." };
  const g = await prisma.gasto.findUnique({ where: { id: gastoId } });
  if (!g || g.estado !== "pendiente") return { ok: false, error: "La factura no está pendiente." };
  await prisma.gasto.update({ where: { id: gastoId }, data: { fecha_programada: fecha ? aFecha(fecha) : null, cuenta_programada_id: fecha ? cuentaId : null, actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "gasto", entidad_id: gastoId, accion: fecha ? "programar_pago" : "desprogramar_pago", datos_despues: { fecha, cuentaId } });
  refrescar();
  return { ok: true };
}

export async function cambiarVencimiento(gastoId: string, fecha: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  if (!FECHA.test(fecha)) return { ok: false, error: "Fecha inválida." };
  const g = await prisma.gasto.findUnique({ where: { id: gastoId } });
  if (!g) return { ok: false, error: "La factura no existe." };
  await prisma.gasto.update({ where: { id: gastoId }, data: { fecha_vencimiento: aFecha(fecha), actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "gasto", entidad_id: gastoId, accion: "cambiar_vencimiento", datos_antes: { vence: g.fecha_vencimiento?.toISOString().slice(0, 10) ?? null }, datos_despues: { vence: fecha } });
  refrescar();
  return { ok: true };
}

// ------------------------------------------------------------------ Configuración de retenciones (administrador)

export interface EntradaConcepto { tipo: "retefuente" | "reteica"; nombre: string; tarifaPbs: number; baseMinimaUvt: number; orden: number; activo: boolean }

export async function guardarConcepto(id: string | null, e: EntradaConcepto): Promise<Resultado> {
  const s = await sesion("administrador");
  if (!s) return { ok: false, error: "Solo administradores." };
  const nombre = e.nombre?.trim();
  if (!nombre || nombre.length < 3) return { ok: false, error: "Escribe el nombre del concepto." };
  if (e.tipo !== "retefuente" && e.tipo !== "reteica") return { ok: false, error: "Tipo inválido." };
  if (!Number.isInteger(e.tarifaPbs) || e.tarifaPbs < 0 || e.tarifaPbs > 5000) return { ok: false, error: "Tarifa inválida (entre 0% y 50%)." };
  if (!Number.isInteger(e.baseMinimaUvt) || e.baseMinimaUvt < 0) return { ok: false, error: "Base mínima inválida." };
  const data = { tipo: e.tipo, nombre, tarifa_pbs: e.tarifaPbs, base_minima_uvt: e.baseMinimaUvt, orden: e.orden || 0, activo: e.activo };
  const antes = id ? await prisma.conceptoRetencion.findUnique({ where: { id } }) : null;
  const c = id ? await prisma.conceptoRetencion.update({ where: { id }, data: { ...data, actualizado_por: s.id } }) : await prisma.conceptoRetencion.create({ data: { ...data, creado_por: s.id } });
  await registrarAuditoria({
    usuario_id: s.id, entidad: "concepto_retencion", entidad_id: c.id, accion: id ? "editar" : "crear",
    datos_antes: antes ? { nombre: antes.nombre, tarifa_pbs: antes.tarifa_pbs, base_minima_uvt: antes.base_minima_uvt } : undefined,
    datos_despues: { nombre, tarifa_pbs: e.tarifaPbs, base_minima_uvt: e.baseMinimaUvt, activo: e.activo },
  });
  refrescar();
  return { ok: true };
}

export async function guardarUvt(anio: number, valor: number): Promise<Resultado> {
  const s = await sesion("administrador");
  if (!s) return { ok: false, error: "Solo administradores." };
  if (!Number.isInteger(anio) || anio < 2020 || anio > 2100) return { ok: false, error: "Año inválido." };
  if (!Number.isInteger(valor) || valor < 10_000 || valor > 500_000) return { ok: false, error: "Valor de la UVT inválido." };
  const clave = `uvt_${anio}`;
  const antes = await prisma.parametro.findUnique({ where: { clave } });
  await prisma.parametro.upsert({
    where: { clave },
    create: { clave, valor: String(valor), descripcion: `Valor de la UVT ${anio}`, creado_por: s.id },
    update: { valor: String(valor), actualizado_por: s.id },
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "parametro", entidad_id: clave, accion: "editar", datos_antes: antes ? { valor: antes.valor } : undefined, datos_despues: { valor } });
  refrescar();
  return { ok: true };
}
