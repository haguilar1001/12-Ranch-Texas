"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { fechaBogota } from "@/lib/tiempo";
import { validarAbono, validarCuentaManual, validarContrato, cuotasPendientes, sumarDias, limpiarNit, saldoCuenta } from "@/lib/cxc/cxc";
import { aplicarSaldoAFavorTx, crearCxcVentaTx, clientePorNitTx, aFecha, dia, diaBogota, CODIGO_CREDITO } from "@/lib/cxc/cxc-bd";
import { formatearNumero } from "@/lib/dinero/numero";

export interface Resultado { ok: boolean; error?: string; n?: number; aviso?: string }

const refrescar = () => ["/admin/cxc", "/admin/cxc/arriendos", "/admin/cxc/revisar", "/admin/tesoreria", "/admin/tesoreria/movimientos", "/admin/ventas-otras", "/admin/resultados", "/"].forEach((r) => revalidatePath(r));
const TIPOS = ["caja_compensacion", "empresa", "colegio", "plataforma", "arrendatario", "persona", "otro"] as const;

async function sesion() {
  const s = await obtenerSesion();
  return s && tieneRol(s.rol, "supervisor") ? s : null;
}

// ------------------------------------------------------------------ Clientes

export interface EntradaCliente { nombre: string; nit?: string; tipo: (typeof TIPOS)[number]; plazo: number; contacto?: string; telefono?: string; email?: string; observaciones?: string; activo?: boolean }

export async function guardarCliente(id: string | null, e: EntradaCliente): Promise<Resultado & { id?: string }> {
  const s = await sesion();
  if (!s) return { ok: false, error: "No autorizado." };
  const nombre = e.nombre?.trim().toUpperCase();
  if (!nombre || nombre.length < 3) return { ok: false, error: "Escribe el nombre o razón social." };
  if (!TIPOS.includes(e.tipo)) return { ok: false, error: "Escoge el tipo de cliente." };
  if (!Number.isInteger(e.plazo) || e.plazo < 0 || e.plazo > 365) return { ok: false, error: "El plazo va de 0 a 365 días." };
  const nit = limpiarNit(e.nit);
  if (nit) {
    const otro = await prisma.clienteCredito.findFirst({ where: { nit, ...(id ? { id: { not: id } } : {}) } });
    if (otro) return { ok: false, error: `El NIT ${nit} ya es de ${otro.nombre}.` };
  }
  const data = { nombre, nit, tipo: e.tipo, plazo_dias: e.plazo, contacto: e.contacto?.trim() || null, telefono: e.telefono?.trim() || null, email: e.email?.trim().toLowerCase() || null, observaciones: e.observaciones?.trim() || null, activo: e.activo ?? true };
  const c = id ? await prisma.clienteCredito.update({ where: { id }, data: { ...data, actualizado_por: s.id } }) : await prisma.clienteCredito.create({ data: { ...data, creado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "cliente_credito", entidad_id: c.id, accion: id ? "editar" : "crear", datos_despues: { nombre, nit, plazo: e.plazo } });
  refrescar();
  return { ok: true, id: c.id };
}

// ------------------------------------------------------------------ Cuentas de cobro

export interface EntradaCuenta { clienteId: string; fecha: string; vence: string; concepto: string; valor: number; linea?: string }

/** Cuenta de cobro manual. Con `linea`, también queda como venta fuera de taquilla de esa línea. */
export async function crearCuentaManual(e: EntradaCuenta): Promise<Resultado> {
  const s = await sesion();
  if (!s) return { ok: false, error: "No autorizado." };
  const v = validarCuentaManual(e, fechaBogota());
  if (!v.ok) return v;
  const linea = e.linea?.trim().toUpperCase() || null;
  if (linea === "GRANJA") return { ok: false, error: "Las ventas de la granja se registran en Granja." };
  const cli = await prisma.clienteCredito.findUnique({ where: { id: e.clienteId } });
  if (!cli) return { ok: false, error: "El cliente no existe." };
  await prisma.$transaction(async (tx) => {
    const vo = linea ? await tx.ventaOtra.create({ data: { fecha: aFecha(e.fecha), linea, valor: e.valor, descripcion: `${e.concepto.trim().toUpperCase()} · ${cli.nombre}`, creado_por: s.id } }) : null;
    await tx.cuentaCobrar.create({ data: { cliente_id: cli.id, origen: "manual", venta_otra_id: vo?.id ?? null, fecha: aFecha(e.fecha), vence: aFecha(e.vence), concepto: e.concepto.trim().toUpperCase(), valor: e.valor, creado_por: s.id } });
    await aplicarSaldoAFavorTx(tx, cli.id, s.id);
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "cuenta_cobrar", entidad_id: cli.id, accion: "crear", datos_despues: { cliente: cli.nombre, valor: e.valor, concepto: e.concepto, linea } });
  refrescar();
  return { ok: true };
}

export async function anularCuenta(id: string, motivo: string): Promise<Resultado> {
  const s = await sesion();
  if (!s) return { ok: false, error: "No autorizado." };
  if (!motivo?.trim() || motivo.trim().length < 3) return { ok: false, error: "Escribe el motivo." };
  const c = await prisma.cuentaCobrar.findUnique({ where: { id } });
  if (!c || c.estado === "anulada") return { ok: false, error: "No existe o ya estaba anulada." };
  if (c.venta_id) return { ok: false, error: "Esta cuenta es de una venta de taquilla: anula o corrige la venta en Caja." };
  if (c.origen === "bonos" || c.entrega_bono_id) return { ok: false, error: "Esta cuenta es de una entrega de bonos: anúlala desde Bonos empresariales." };
  const m = motivo.trim().toUpperCase();
  await prisma.$transaction(async (tx) => {
    await tx.aplicacionAbono.updateMany({ where: { cuenta_cobrar_id: id, anulada: false }, data: { anulada: true, actualizado_por: s.id } });
    await tx.cuentaCobrar.update({ where: { id }, data: { estado: "anulada", motivo_anulacion: m, anulado_por: s.id, anulado_en: new Date(), actualizado_por: s.id } });
    if (c.venta_otra_id) await tx.ventaOtra.update({ where: { id: c.venta_otra_id }, data: { estado: "anulada", motivo_anulacion: m, anulada_por: s.id, anulada_en: new Date(), actualizado_por: s.id } });
    // Lo que estaba abonado a esta cuenta queda a favor y se cruza con otras pendientes.
    await aplicarSaldoAFavorTx(tx, c.cliente_id, s.id);
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "cuenta_cobrar", entidad_id: id, accion: "anular", datos_antes: { valor: c.valor, concepto: c.concepto }, datos_despues: { motivo: m } });
  refrescar();
  return { ok: true };
}

// ------------------------------------------------------------------ Abonos (pagos y anticipos)

export interface EntradaAbono { clienteId: string; fecha: string; valor: number; cuentaId: string | null; referencia?: string; observacion?: string }

/** Plata que entra de un cliente: entra a tesorería y se cruza con sus cuentas (lo que sobra queda a favor). */
export async function registrarAbono(e: EntradaAbono): Promise<Resultado> {
  const s = await sesion();
  if (!s) return { ok: false, error: "No autorizado." };
  const [cli, hay, cuenta] = await Promise.all([
    prisma.clienteCredito.findUnique({ where: { id: e.clienteId } }),
    prisma.cuentaTesoreria.count({ where: { activo: true } }),
    e.cuentaId ? prisma.cuentaTesoreria.findUnique({ where: { id: e.cuentaId } }) : null,
  ]);
  if (!cli) return { ok: false, error: "El cliente no existe." };
  if (e.cuentaId && !cuenta?.activo) return { ok: false, error: "La cuenta no existe o está inactiva." };
  const v = validarAbono(e, fechaBogota(), hay > 0, cuenta ? dia(cuenta.fecha_inicial) : null);
  if (!v.ok) return v;
  const antes = await prisma.cuentaCobrar.findMany({ where: { cliente_id: cli.id, estado: "pendiente" }, include: { aplicaciones: { where: { anulada: false } } } });
  const debe = antes.reduce((t, c) => t + saldoCuenta(c.valor, c.estado, c.aplicaciones), 0);
  await prisma.$transaction(async (tx) => {
    const mov = cuenta ? await tx.movimientoTesoreria.create({
      data: { cuenta_id: cuenta.id, tipo: "ingreso", categoria: "abono_cliente", fecha: aFecha(e.fecha), valor: e.valor, concepto: `${e.valor > debe ? (debe ? "PAGO Y ANTICIPO" : "ANTICIPO") : "ABONO"} DE ${cli.nombre}`.slice(0, 190), tercero: cli.nombre, referencia: e.referencia?.trim() || null, creado_por: s.id },
    }) : null;
    await tx.abonoCliente.create({ data: { cliente_id: cli.id, fecha: aFecha(e.fecha), valor: e.valor, cuenta_tesoreria_id: cuenta?.id ?? null, movimiento_tesoreria_id: mov?.id ?? null, referencia: e.referencia?.trim() || null, observacion: e.observacion?.trim() || null, creado_por: s.id } });
    await aplicarSaldoAFavorTx(tx, cli.id, s.id);
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "abono_cliente", entidad_id: cli.id, accion: "crear", datos_despues: { cliente: cli.nombre, valor: e.valor, cuenta: cuenta?.nombre ?? null } });
  refrescar();
  return { ok: true, aviso: e.valor > debe ? `Quedaron ${formatearNumero((e.valor - debe), { max: 3 })} pesos a favor del cliente (anticipo).` : undefined };
}

export async function anularAbono(id: string, motivo: string): Promise<Resultado> {
  const s = await sesion();
  if (!s) return { ok: false, error: "No autorizado." };
  if (!motivo?.trim() || motivo.trim().length < 3) return { ok: false, error: "Escribe el motivo." };
  const a = await prisma.abonoCliente.findUnique({ where: { id }, include: { aplicaciones: { where: { anulada: false } } } });
  if (!a || a.anulado) return { ok: false, error: "No existe o ya estaba anulado." };
  const m = motivo.trim().toUpperCase();
  const marca = { anulado: true, motivo_anulacion: m, anulado_por: s.id, anulado_en: new Date(), actualizado_por: s.id };
  await prisma.$transaction(async (tx) => {
    await tx.aplicacionAbono.updateMany({ where: { abono_id: id, anulada: false }, data: { anulada: true, actualizado_por: s.id } });
    await tx.cuentaCobrar.updateMany({ where: { id: { in: a.aplicaciones.map((x) => x.cuenta_cobrar_id) }, estado: "pagada" }, data: { estado: "pendiente", actualizado_por: s.id } });
    await tx.abonoCliente.update({ where: { id }, data: marca });
    if (a.movimiento_tesoreria_id) await tx.movimientoTesoreria.updateMany({ where: { id: a.movimiento_tesoreria_id, anulado: false }, data: marca });
    await aplicarSaldoAFavorTx(tx, a.cliente_id, s.id);
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "abono_cliente", entidad_id: id, accion: "anular", datos_antes: { valor: a.valor }, datos_despues: { motivo: m } });
  refrescar();
  return { ok: true };
}

// ------------------------------------------------------------------ Arriendos

export interface EntradaContrato { clienteId: string; descripcion: string; cuota: number; diaCobro: number; desde: string; hasta: string | null; activo?: boolean }

export async function guardarContrato(id: string | null, e: EntradaContrato): Promise<Resultado> {
  const s = await sesion();
  if (!s) return { ok: false, error: "No autorizado." };
  const v = validarContrato(e);
  if (!v.ok) return v;
  const data = { cliente_id: e.clienteId, descripcion: e.descripcion.trim().toUpperCase(), cuota: e.cuota, dia_cobro: e.diaCobro, desde: aFecha(e.desde), hasta: e.hasta ? aFecha(e.hasta) : null, activo: e.activo ?? true };
  const c = id ? await prisma.contratoArriendo.update({ where: { id }, data: { ...data, actualizado_por: s.id } }) : await prisma.contratoArriendo.create({ data: { ...data, creado_por: s.id } });
  await prisma.clienteCredito.updateMany({ where: { id: e.clienteId, tipo: "empresa" }, data: { tipo: "arrendatario" } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "contrato_arriendo", entidad_id: c.id, accion: id ? "editar" : "crear", datos_despues: { descripcion: data.descripcion, cuota: e.cuota, desde: e.desde } });
  refrescar();
  return { ok: true };
}

/** Genera las cuotas de arriendo que ya debieron cobrarse: cuenta de cobro + venta (línea ARRIENDOS). */
export async function generarCuotas(): Promise<Resultado> {
  const s = await sesion();
  if (!s) return { ok: false, error: "No autorizado." };
  const hoy = fechaBogota();
  const contratos = await prisma.contratoArriendo.findMany({ where: { activo: true }, include: { cliente: true, cuentas: { select: { periodo: true } } } });
  let n = 0;
  for (const c of contratos) {
    const pend = cuotasPendientes({ desde: dia(c.desde), hasta: c.hasta ? dia(c.hasta) : null, diaCobro: c.dia_cobro, activo: c.activo }, hoy, new Set(c.cuentas.map((x) => x.periodo ?? "")));
    for (const p of pend) {
      await prisma.$transaction(async (tx) => {
        const vo = await tx.ventaOtra.create({ data: { fecha: aFecha(p.fecha), linea: "ARRIENDOS", valor: c.cuota, descripcion: `ARRIENDO ${p.periodo} · ${c.descripcion} · ${c.cliente.nombre}`, creado_por: s.id } });
        await tx.cuentaCobrar.create({
          data: { cliente_id: c.cliente_id, origen: "arriendo", venta_otra_id: vo.id, contrato_id: c.id, periodo: p.periodo, fecha: aFecha(p.fecha), vence: aFecha(sumarDias(p.fecha, c.cliente.plazo_dias)), concepto: `ARRIENDO ${p.periodo} · ${c.descripcion}`, valor: c.cuota, creado_por: s.id },
        });
        await aplicarSaldoAFavorTx(tx, c.cliente_id, s.id);
      });
      n += 1;
    }
  }
  if (n) await registrarAuditoria({ usuario_id: s.id, entidad: "contrato_arriendo", entidad_id: "cuotas", accion: "generar", datos_despues: { cuotas: n } });
  refrescar();
  return { ok: true, n };
}

// ------------------------------------------------------------------ Ventas de taquilla que eran a crédito

/** Pasa una venta (pagada con otro medio, p. ej. DAVIPLATA) a CRÉDITO y la deja en cartera. */
export async function pasarACredito(pagoId: string, razonSocial: string, nit: string): Promise<Resultado> {
  const s = await sesion();
  if (!s) return { ok: false, error: "No autorizado." };
  const nombre = razonSocial?.trim().toUpperCase();
  if (!nombre || nombre.length < 3) return { ok: false, error: "Escribe la razón social de quien debe." };
  const [p, credito] = await Promise.all([
    prisma.ventaPago.findUnique({ where: { id: pagoId }, include: { medio_pago: { select: { nombre: true } }, venta: { select: { id: true, numero_venta: true, creado_en: true, estado: true, cantidad_asistentes: true, comprador_nit: true, cuenta_cobrar: { select: { id: true } } } } } }),
    prisma.medioPago.findUnique({ where: { codigo: CODIGO_CREDITO } }),
  ]);
  if (!p || p.venta.estado !== "completada") return { ok: false, error: "La venta no existe o está anulada." };
  if (!credito) return { ok: false, error: "Falta el medio de pago CRÉDITO." };
  if (p.venta.cuenta_cobrar) return { ok: false, error: "Esa venta ya está en cartera." };
  const nitLimpio = limpiarNit(nit) ?? limpiarNit(p.venta.comprador_nit);
  await prisma.$transaction(async (tx) => {
    await tx.ventaPago.update({ where: { id: p.id }, data: { medio_pago_id: credito.id, actualizado_por: s.id } });
    await tx.venta.update({ where: { id: p.venta.id }, data: { comprador_razon_social: nombre, ...(nitLimpio ? { comprador_nit: nitLimpio } : {}), actualizado_por: s.id } });
    if (nitLimpio) {
      await crearCxcVentaTx(tx, { ventaId: p.venta.id, numero: p.venta.numero_venta, razonSocial: nombre, nit: nitLimpio, monto: p.monto, fecha: diaBogota(p.venta.creado_en), asistentes: p.venta.cantidad_asistentes, usuarioId: s.id });
    } else {
      const cli = await clientePorNitTx(tx, nombre, null, s.id);
      const fecha = diaBogota(p.venta.creado_en);
      await tx.cuentaCobrar.create({ data: { cliente_id: cli.id, origen: "taquilla", venta_id: p.venta.id, fecha: aFecha(fecha), vence: aFecha(sumarDias(fecha, cli.plazo)), concepto: `VENTA TAQUILLA N.° ${p.venta.numero_venta} · ${p.venta.cantidad_asistentes} PERSONAS`, valor: p.monto, creado_por: s.id } });
      await aplicarSaldoAFavorTx(tx, cli.id, s.id);
    }
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "venta", entidad_id: p.venta.id, accion: "pasar_a_credito", datos_antes: { medio: p.medio_pago.nombre }, datos_despues: { medio: "CRÉDITO", cliente: nombre, nit: nitLimpio, monto: p.monto } });
  refrescar();
  return { ok: true };
}
