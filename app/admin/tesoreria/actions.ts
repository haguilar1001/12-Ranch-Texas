"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { fechaBogota, fechaAMD } from "@/lib/tiempo";
import {
  validarCuenta, validarMovimiento, validarTraslado, recepcionVenta,
  type EntradaCuenta, type EntradaMovimiento, type EntradaTraslado,
} from "@/lib/tesoreria/tesoreria";
import { dia } from "@/lib/tesoreria/tesoreria-bd";
import { anularPagoTx } from "@/lib/cxp/pagar-bd";

export interface Resultado { ok: boolean; error?: string; n?: number }

const refrescar = () => ["/admin/tesoreria", "/admin/tesoreria/movimientos", "/admin/tesoreria/recibir", "/"].forEach((r) => revalidatePath(r));
const aFecha = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T00:00:00Z`);

async function sesion(rol: "supervisor" | "administrador") {
  const s = await obtenerSesion();
  return s && tieneRol(s.rol, rol) ? s : null;
}

// ------------------------------------------------------------------ Cuentas (administrador)

export async function guardarCuenta(id: string | null, e: EntradaCuenta): Promise<Resultado> {
  const s = await sesion("administrador");
  if (!s) return { ok: false, error: "Solo administradores configuran las cuentas." };
  const v = validarCuenta(e, fechaBogota());
  if (!v.ok) return v;
  const d = v.datos;
  const data = {
    nombre: d.nombre, tipo: d.tipo, entidad: d.entidad ?? null, numero: d.numero ?? null, saldo_inicial: d.saldoInicial,
    fecha_inicial: aFecha(d.fechaInicial), fondo_fijo: d.fondoFijo ?? null, observaciones: d.observaciones ?? null, orden: d.orden ?? 0,
  };
  if (id) {
    const antes = await prisma.cuentaTesoreria.findUnique({ where: { id } });
    if (!antes) return { ok: false, error: "La cuenta no existe." };
    const previo = await prisma.movimientoTesoreria.findFirst({ where: { cuenta_id: id, anulado: false, fecha: { lt: data.fecha_inicial } } });
    if (previo) return { ok: false, error: `Hay movimientos antes del ${fechaAMD(d.fechaInicial)}: la fecha del saldo inicial no puede ser posterior a ellos.` };
    await prisma.cuentaTesoreria.update({ where: { id }, data: { ...data, actualizado_por: s.id } });
    await registrarAuditoria({
      usuario_id: s.id, entidad: "cuenta_tesoreria", entidad_id: id, accion: "editar",
      datos_antes: { nombre: antes.nombre, saldo_inicial: antes.saldo_inicial, fecha_inicial: dia(antes.fecha_inicial) },
      datos_despues: { nombre: d.nombre, saldo_inicial: d.saldoInicial, fecha_inicial: d.fechaInicial },
    });
  } else {
    const c = await prisma.cuentaTesoreria.create({ data: { ...data, creado_por: s.id } });
    await registrarAuditoria({ usuario_id: s.id, entidad: "cuenta_tesoreria", entidad_id: c.id, accion: "crear", datos_despues: { nombre: d.nombre, tipo: d.tipo, saldo_inicial: d.saldoInicial, fecha_inicial: d.fechaInicial } });
  }
  refrescar();
  return { ok: true };
}

export async function activarCuenta(id: string, activo: boolean): Promise<Resultado> {
  const s = await sesion("administrador");
  if (!s) return { ok: false, error: "No autorizado." };
  await prisma.cuentaTesoreria.update({ where: { id }, data: { activo, actualizado_por: s.id } });
  if (!activo) await prisma.medioPago.updateMany({ where: { cuenta_tesoreria_id: id }, data: { cuenta_tesoreria_id: null } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "cuenta_tesoreria", entidad_id: id, accion: activo ? "activar" : "inactivar" });
  refrescar();
  return { ok: true };
}

/** A qué cuenta llega la plata de un medio de pago (null = no se recibe en tesorería). */
export async function asignarCuentaMedio(medioId: string, cuentaId: string | null): Promise<Resultado> {
  const s = await sesion("administrador");
  if (!s) return { ok: false, error: "No autorizado." };
  const m = await prisma.medioPago.findUnique({ where: { id: medioId } });
  if (!m) return { ok: false, error: "El medio de pago no existe." };
  if (m.es_efectivo && cuentaId) return { ok: false, error: "El efectivo llega por los recaudos de taquilla, no se asigna a una cuenta." };
  await prisma.medioPago.update({ where: { id: medioId }, data: { cuenta_tesoreria_id: cuentaId, actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "medio_pago", entidad_id: medioId, accion: "asignar_cuenta", datos_antes: { cuenta: m.cuenta_tesoreria_id }, datos_despues: { cuenta: cuentaId } });
  refrescar();
  return { ok: true };
}

// ------------------------------------------------------------------ Movimientos (supervisor)

async function cuentaActiva(id: string) {
  const c = await prisma.cuentaTesoreria.findUnique({ where: { id } });
  return c?.activo ? c : null;
}

export async function registrarMovimiento(e: EntradaMovimiento): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const c = await cuentaActiva(e.cuentaId);
  if (!c) return { ok: false, error: "La cuenta no existe o está inactiva." };
  const v = validarMovimiento(e, fechaBogota(), dia(c.fecha_inicial));
  if (!v.ok) return v;
  const d = v.datos;
  const m = await prisma.movimientoTesoreria.create({
    data: {
      cuenta_id: c.id, tipo: d.tipo, categoria: d.categoria, fecha: aFecha(d.fecha), valor: d.valor, concepto: d.concepto,
      tercero: d.tercero ?? null, referencia: d.referencia ?? null, creado_por: s.id,
    },
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "movimiento_tesoreria", entidad_id: m.id, accion: "crear", datos_despues: { cuenta: c.nombre, tipo: d.tipo, categoria: d.categoria, valor: d.valor, concepto: d.concepto } });
  refrescar();
  return { ok: true };
}

export async function registrarTraslado(e: EntradaTraslado): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const [o, d] = await Promise.all([cuentaActiva(e.origenId), cuentaActiva(e.destinoId)]);
  if (!o || !d) return { ok: false, error: "Alguna de las cuentas no existe o está inactiva." };
  const v = validarTraslado(e, fechaBogota(), { origen: dia(o.fecha_inicial), destino: dia(d.fecha_inicial) });
  if (!v.ok) return v;
  const t = v.datos;
  const trasladoId = randomUUID();
  const comun = { categoria: "traslado" as const, fecha: aFecha(t.fecha), valor: t.valor, referencia: t.referencia ?? null, traslado_id: trasladoId, creado_por: s.id };
  await prisma.$transaction([
    prisma.movimientoTesoreria.create({ data: { ...comun, cuenta_id: o.id, tipo: "egreso", concepto: `${t.concepto} → ${d.nombre}` } }),
    prisma.movimientoTesoreria.create({ data: { ...comun, cuenta_id: d.id, tipo: "ingreso", concepto: `${t.concepto} ← ${o.nombre}` } }),
  ]);
  await registrarAuditoria({ usuario_id: s.id, entidad: "movimiento_tesoreria", entidad_id: trasladoId, accion: "traslado", datos_despues: { origen: o.nombre, destino: d.nombre, valor: t.valor } });
  refrescar();
  return { ok: true };
}

/** Anula un movimiento (un traslado se anula completo: sus dos patas). Queda visible, tachado. */
export async function anularMovimiento(id: string, motivo: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  if (!motivo?.trim() || motivo.trim().length < 3) return { ok: false, error: "Escribe el motivo." };
  const m = await prisma.movimientoTesoreria.findUnique({ where: { id } });
  if (!m) return { ok: false, error: "No existe." };
  if (m.anulado) return { ok: false, error: "Ya estaba anulado." };
  // Un abono de cliente se anula desde cartera (reabre las cuentas que había pagado).
  if (await prisma.abonoCliente.findUnique({ where: { movimiento_tesoreria_id: id } })) {
    return { ok: false, error: "Este ingreso es un abono de cliente: anúlalo en Cuentas por cobrar para que la cartera quede bien." };
  }
  // Un pago a proveedor se anula con su pago: la factura vuelve a quedar por pagar.
  const pago = await prisma.pagoProveedor.findUnique({ where: { movimiento_tesoreria_id: id } });
  if (pago) {
    await prisma.$transaction((tx) => anularPagoTx(tx, pago.id, motivo.trim(), s.id));
    await registrarAuditoria({ usuario_id: s.id, entidad: "pago_proveedor", entidad_id: pago.id, accion: "anular", datos_antes: { valor: pago.valor, factura: pago.gasto_id }, datos_despues: { motivo: motivo.trim() } });
    refrescar();
    revalidatePath("/admin/cxp");
    return { ok: true, n: 1 };
  }
  // La venta electrónica y su comisión del mismo día también van juntas.
  const where = m.traslado_id
    ? { traslado_id: m.traslado_id }
    : m.dia_venta && m.medio_pago_id
      ? { medio_pago_id: m.medio_pago_id, dia_venta: m.dia_venta, categoria: { in: ["venta_electronica" as const, "comision_bancaria" as const] } }
      : { id };
  const r = await prisma.movimientoTesoreria.updateMany({
    where: { ...where, anulado: false },
    data: { anulado: true, motivo_anulacion: motivo.trim().toUpperCase(), anulado_por: s.id, anulado_en: new Date(), actualizado_por: s.id },
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "movimiento_tesoreria", entidad_id: id, accion: "anular", datos_antes: { valor: m.valor, concepto: m.concepto, categoria: m.categoria }, datos_despues: { motivo: motivo.trim(), movimientos: r.count } });
  refrescar();
  return { ok: true, n: r.count };
}

// ------------------------------------------------------------------ Recibir lo que llega de la taquilla

/** Recibe en una cuenta (caja general) los recaudos de taquilla escogidos, cada uno con la fecha en que se hizo. */
export async function recibirRecaudos(ids: string[], cuentaId: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  if (!ids.length) return { ok: false, error: "Escoge al menos un recaudo." };
  const c = await cuentaActiva(cuentaId);
  if (!c) return { ok: false, error: "La cuenta no existe o está inactiva." };
  const [movs, ya] = await Promise.all([
    prisma.movimientoCaja.findMany({
      where: { id: { in: ids }, tipo: "egreso", clase_egreso: "recaudo" },
      select: { id: true, monto: true, creado_en: true, numero: true, tercero: true, concepto: true, turno: { select: { caja: { select: { nombre: true } } } } },
    }),
    prisma.movimientoTesoreria.findMany({ where: { anulado: false, movimiento_caja_id: { in: ids } }, select: { movimiento_caja_id: true } }),
  ]);
  const recibidos = new Set(ya.map((y) => y.movimiento_caja_id));
  const fi = dia(c.fecha_inicial);
  const nuevos = movs.filter((m) => !recibidos.has(m.id)).map((m) => ({ m, fecha: new Date(m.creado_en.getTime() - 5 * 3600_000).toISOString().slice(0, 10) }));
  if (nuevos.some((n) => n.fecha < fi)) return { ok: false, error: `Hay recaudos anteriores al ${fi}, fecha del saldo inicial de ${c.nombre}.` };
  if (!nuevos.length) return { ok: false, error: "Esos recaudos ya estaban recibidos." };
  await prisma.$transaction(nuevos.map(({ m, fecha }) => prisma.movimientoTesoreria.create({
    data: {
      cuenta_id: c.id, tipo: "ingreso", categoria: "recaudo_taquilla", fecha: aFecha(fecha), valor: m.monto,
      concepto: `RECAUDO ${m.turno.caja.nombre}${m.numero ? ` · COMPROBANTE ${m.numero}` : ""}`, tercero: m.tercero, movimiento_caja_id: m.id, creado_por: s.id,
    },
  })));
  await registrarAuditoria({ usuario_id: s.id, entidad: "movimiento_tesoreria", entidad_id: c.id, accion: "recibir_recaudos", datos_despues: { cuenta: c.nombre, n: nuevos.length, total: nuevos.reduce((t, n) => t + n.m.monto, 0) } });
  refrescar();
  return { ok: true, n: nuevos.length };
}

/**
 * Recibe las ventas electrónicas de un medio en un día. Lo vendido entra completo; si llegó menos,
 * la diferencia queda como comisión (egreso) en la misma cuenta.
 */
export async function recibirVentaElectronica(medioId: string, diaVenta: string, recibido: number, fechaLlegada: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const medio = await prisma.medioPago.findUnique({ where: { id: medioId }, include: { cuenta_tesoreria: true } });
  const c = medio?.cuenta_tesoreria;
  if (!medio || !c?.activo) return { ok: false, error: "Ese medio de pago no tiene una cuenta activa asignada." };
  const hoy = fechaBogota();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaLlegada) || fechaLlegada > hoy || fechaLlegada < diaVenta) return { ok: false, error: "La fecha en que llegó debe estar entre el día de la venta y hoy." };
  const ya = await prisma.movimientoTesoreria.findFirst({ where: { anulado: false, categoria: "venta_electronica", medio_pago_id: medioId, dia_venta: aFecha(diaVenta) } });
  if (ya) return { ok: false, error: "Esas ventas ya estaban recibidas." };
  const [{ vendido }] = await prisma.$queryRaw<{ vendido: number }[]>`
    SELECT COALESCE(SUM(vp.monto), 0)::int AS vendido
    FROM venta_pagos vp JOIN ventas v ON v.id = vp.venta_id
    JOIN turnos_caja t ON t.id = v.turno_id JOIN cajas cj ON cj.id = t.caja_id
    WHERE v.estado = 'completada' AND cj.es_prueba = false AND vp.medio_pago_id = ${medioId}
      AND to_char((v.creado_en AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') = ${diaVenta}`;
  const r = recepcionVenta(vendido, recibido);
  if (!r.ok) return r;
  const comun = { cuenta_id: c.id, fecha: aFecha(fechaLlegada), medio_pago_id: medioId, dia_venta: aFecha(diaVenta), creado_por: s.id };
  await prisma.$transaction([
    prisma.movimientoTesoreria.create({ data: { ...comun, tipo: "ingreso", categoria: "venta_electronica", valor: r.datos.ingreso, concepto: `VENTAS ${medio.nombre} DEL ${diaVenta}` } }),
    ...(r.datos.comision ? [prisma.movimientoTesoreria.create({ data: { ...comun, tipo: "egreso", categoria: "comision_bancaria", valor: r.datos.comision, concepto: `COMISIÓN ${medio.nombre} DEL ${diaVenta}` } })] : []),
  ]);
  await registrarAuditoria({ usuario_id: s.id, entidad: "movimiento_tesoreria", entidad_id: medioId, accion: "recibir_ventas", datos_despues: { cuenta: c.nombre, dia: diaVenta, vendido, recibido } });
  refrescar();
  return { ok: true };
}
