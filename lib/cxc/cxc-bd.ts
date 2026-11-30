import { prisma, type Tx } from "@/lib/db";
import { aplicarAbono, saldoCuenta, resumenEdades, edad, sumarDias, limpiarNit, type Edad } from "./cxc";

// Cartera: operaciones dentro de transacciones y consultas. La lógica está en ./cxc (pura).

export const dia = (d: Date) => d.toISOString().slice(0, 10);
export const aFecha = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T00:00:00Z`);
export const diaBogota = (d: Date) => new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
export const CODIGO_CREDITO = "por_cobrar";

/** Cliente de crédito por NIT (lo crea si no existe). */
export async function clientePorNitTx(tx: Tx, nombre: string, nit: string | null, usuarioId: string): Promise<{ id: string; plazo: number }> {
  const n = limpiarNit(nit);
  const nom = nombre.trim().toUpperCase();
  const ya = n ? await tx.clienteCredito.findUnique({ where: { nit: n } }) : await tx.clienteCredito.findFirst({ where: { nombre: nom, nit: null } });
  if (ya) return { id: ya.id, plazo: ya.plazo_dias };
  const c = await tx.clienteCredito.create({ data: { nombre: nom, nit: n, creado_por: usuarioId } });
  return { id: c.id, plazo: c.plazo_dias };
}

/** Cruza lo que el cliente tiene a favor (abonos sin aplicar) contra sus cuentas pendientes. */
export async function aplicarSaldoAFavorTx(tx: Tx, clienteId: string, usuarioId: string) {
  const [abonos, cuentas] = await Promise.all([
    tx.abonoCliente.findMany({ where: { cliente_id: clienteId, anulado: false }, include: { aplicaciones: { where: { anulada: false } } }, orderBy: [{ fecha: "asc" }, { creado_en: "asc" }] }),
    tx.cuentaCobrar.findMany({ where: { cliente_id: clienteId, estado: "pendiente" }, include: { aplicaciones: { where: { anulada: false } } } }),
  ]);
  const pend = cuentas.map((c) => ({ id: c.id, vence: dia(c.vence), saldo: saldoCuenta(c.valor, c.estado, c.aplicaciones) }));
  for (const a of abonos) {
    const libre = a.valor - a.aplicaciones.reduce((t, x) => t + x.valor, 0);
    if (libre <= 0) continue;
    const r = aplicarAbono(libre, pend);
    for (const ap of r.aplicaciones) {
      await tx.aplicacionAbono.create({ data: { abono_id: a.id, cuenta_cobrar_id: ap.cuentaId, valor: ap.valor, creado_por: usuarioId } });
      const p = pend.find((x) => x.id === ap.cuentaId)!;
      p.saldo -= ap.valor;
      if (p.saldo <= 0) await tx.cuentaCobrar.update({ where: { id: p.id }, data: { estado: "pagada", actualizado_por: usuarioId } });
    }
  }
}

/** Cuenta por cobrar de una venta de taquilla a crédito (dentro de la transacción de la venta). */
export async function crearCxcVentaTx(tx: Tx, v: { ventaId: string; numero: number; razonSocial: string; nit: string; monto: number; fecha: string; asistentes: number; usuarioId: string }) {
  const cli = await clientePorNitTx(tx, v.razonSocial, v.nit, v.usuarioId);
  await tx.cuentaCobrar.create({
    data: {
      cliente_id: cli.id, origen: "taquilla", venta_id: v.ventaId, fecha: aFecha(v.fecha), vence: aFecha(sumarDias(v.fecha, cli.plazo)),
      concepto: `VENTA TAQUILLA N.° ${v.numero} · ${v.asistentes} PERSONAS`, valor: v.monto, creado_por: v.usuarioId,
    },
  });
  await aplicarSaldoAFavorTx(tx, cli.id, v.usuarioId);
}

/** Al anular una venta, su cuenta por cobrar se anula y lo abonado vuelve a quedar a favor del cliente. */
export async function anularCxcVentaTx(tx: Tx, ventaId: string, motivo: string, usuarioId: string) {
  const c = await tx.cuentaCobrar.findUnique({ where: { venta_id: ventaId } });
  if (!c || c.estado === "anulada") return;
  await tx.aplicacionAbono.updateMany({ where: { cuenta_cobrar_id: c.id, anulada: false }, data: { anulada: true, actualizado_por: usuarioId } });
  await tx.cuentaCobrar.update({ where: { id: c.id }, data: { estado: "anulada", motivo_anulacion: motivo.toUpperCase(), anulado_por: usuarioId, anulado_en: new Date(), actualizado_por: usuarioId } });
}

// ------------------------------------------------------------------ Consultas

export interface CuentaVista {
  id: string; numero: number; clienteId: string; cliente: string; nit: string | null; origen: string; concepto: string; fecha: string; vence: string;
  valor: number; abonado: number; saldo: number; estado: string; edad: Edad; diasVencida: number;
}

export async function cuentasCobrar(hoy: string, filtro: { clienteId?: string; soloPendientes?: boolean } = {}): Promise<CuentaVista[]> {
  const cs = await prisma.cuentaCobrar.findMany({
    where: { ...(filtro.clienteId ? { cliente_id: filtro.clienteId } : {}), ...(filtro.soloPendientes ? { estado: "pendiente" } : { estado: { not: "anulada" } }) },
    include: { cliente: { select: { nombre: true, nit: true } }, aplicaciones: { where: { anulada: false }, select: { valor: true } } },
    orderBy: [{ vence: "asc" }, { numero: "asc" }],
  });
  return cs.map((c) => {
    const saldo = saldoCuenta(c.valor, c.estado, c.aplicaciones);
    const vence = dia(c.vence);
    return {
      id: c.id, numero: c.numero, clienteId: c.cliente_id, cliente: c.cliente.nombre, nit: c.cliente.nit, origen: c.origen, concepto: c.concepto,
      fecha: dia(c.fecha), vence, valor: c.valor, abonado: c.valor - saldo, saldo, estado: c.estado, edad: edad(vence, hoy),
      diasVencida: Math.max(0, Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${vence}T00:00:00Z`)) / 86_400_000)),
    };
  });
}

export async function resumenCartera(hoy: string) {
  const [cs, clientes, abonos] = await Promise.all([
    cuentasCobrar(hoy, { soloPendientes: true }),
    prisma.clienteCredito.findMany({ select: { id: true, nombre: true, nit: true, tipo: true, plazo_dias: true, activo: true } }),
    prisma.abonoCliente.findMany({ where: { anulado: false }, select: { cliente_id: true, valor: true, aplicaciones: { where: { anulada: false }, select: { valor: true } } } }),
  ]);
  const aFavor = new Map<string, number>();
  for (const a of abonos) aFavor.set(a.cliente_id, (aFavor.get(a.cliente_id) ?? 0) + a.valor - a.aplicaciones.reduce((t, x) => t + x.valor, 0));
  const porCliente = clientes.map((c) => {
    const mias = cs.filter((x) => x.clienteId === c.id);
    return {
      id: c.id, nombre: c.nombre, nit: c.nit, tipo: c.tipo, plazo: c.plazo_dias, activo: c.activo,
      saldo: mias.reduce((t, x) => t + x.saldo, 0), vencido: mias.filter((x) => x.diasVencida > 0).reduce((t, x) => t + x.saldo, 0),
      cuentas: mias.length, aFavor: aFavor.get(c.id) ?? 0, masVieja: mias[0]?.vence ?? null,
    };
  }).filter((c) => c.saldo > 0 || c.aFavor > 0 || c.activo).sort((a, b) => b.saldo - a.saldo || a.nombre.localeCompare(b.nombre));
  return {
    porCliente, edades: resumenEdades(cs, hoy), total: cs.reduce((t, x) => t + x.saldo, 0),
    vencido: cs.filter((x) => x.diasVencida > 0).reduce((t, x) => t + x.saldo, 0), aFavor: [...aFavor.values()].reduce((t, v) => t + v, 0), cuentas: cs,
  };
}

/** Ventas de taquilla pagadas con un medio (p. ej. DAVIPLATA) que pueden ser en realidad a crédito. */
export async function ventasPorRevisar(medioNombre: string, desde: string) {
  const medio = await prisma.medioPago.findFirst({ where: { nombre: medioNombre } });
  if (!medio) return [];
  const ps = await prisma.ventaPago.findMany({
    where: { medio_pago_id: medio.id, venta: { estado: "completada" }, creado_en: { gte: new Date(`${desde}T00:00:00-05:00`) } },
    include: { venta: { select: { id: true, numero_venta: true, creado_en: true, comprador_nombre: true, comprador_razon_social: true, comprador_nit: true, cantidad_asistentes: true, total_cobrado: true, cuenta_cobrar: { select: { id: true } } } } },
    orderBy: { creado_en: "desc" },
  });
  return ps.map((p) => ({
    pagoId: p.id, ventaId: p.venta.id, numero: p.venta.numero_venta, fecha: diaBogota(p.venta.creado_en), monto: p.monto,
    cliente: p.venta.comprador_razon_social ?? p.venta.comprador_nombre ?? null, nit: p.venta.comprador_nit, asistentes: p.venta.cantidad_asistentes, yaEnCartera: !!p.venta.cuenta_cobrar,
  }));
}
