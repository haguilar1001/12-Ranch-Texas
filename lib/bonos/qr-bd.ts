import { randomUUID } from "node:crypto";
import { prisma, type Tx } from "@/lib/db";
import { fechaAMD } from "@/lib/tiempo";
import { cantidadActiva, estaVencida, saldoLinea, type Res } from "./bonos";
import { codigoBono, type BonoQrTiquete } from "./taquilla";
import { payloadBono } from "./qr";
import type { FilaRedencion, RedencionAnulada } from "./bonos-bd";

// QR de los bonos: uno por bono, de un solo uso. "Usado" = tiene una redención sin anular; por eso al
// anular o corregir la venta queda libre sin tocar nada más. Una línea de entrega con QR se redime
// SOLO escaneando (ver registrarRedencionTx y saldosRedimibles en bonos-bd).

const dia = (d: Date) => d.toISOString().slice(0, 10);

const conTodo = {
  lote: { select: { anio: true, numero: true, cliente: { select: { nombre: true } } } },
  detalle: {
    include: {
      paquete: { select: { nombre: true } },
      entrega: { select: { id: true, estado: true, cerrada_en: true, vence: true } },
      redenciones: { select: { cantidad: true, anulada: true } },
      vencimiento: { select: { cantidad: true } },
    },
  },
  redenciones: { where: { anulada: false }, select: { fecha: true, venta_id: true, venta: { select: { numero_venta: true } } } },
} as const;

/**
 * Crea los QR que falten en una entrega: tantos como bonos con saldo que aún no tengan un QR libre.
 * Llamarla otra vez no duplica. Devuelve cuántos creó.
 */
export async function generarQrsTx(tx: Tx, entregaId: string, usuarioId: string): Promise<Res<number>> {
  const e = await tx.entregaBono.findUnique({ where: { id: entregaId }, select: { lote_id: true } });
  if (!e) return { ok: false, error: "La entrega no existe." };
  // El lote primero (el consecutivo es por lote) y luego entrega y líneas, como en redención y cierre.
  await tx.$queryRaw`SELECT id FROM lotes_bono WHERE id = ${e.lote_id} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM entregas_bono WHERE id = ${entregaId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM entregas_bono_detalle WHERE entrega_id = ${entregaId} ORDER BY id FOR UPDATE`;
  const ent = await tx.entregaBono.findUniqueOrThrow({
    where: { id: entregaId },
    include: { detalle: { orderBy: { creado_en: "asc" }, include: { redenciones: { select: { cantidad: true, anulada: true } }, vencimiento: { select: { cantidad: true } }, _count: { select: { bonos_qr: { where: { redenciones: { none: { anulada: false } } } } } } } } },
  });
  if (ent.estado !== "activa") return { ok: false, error: "La entrega está anulada." };
  if (ent.cerrada_en) return { ok: false, error: "La entrega ya se cerró por vencimiento." };
  let n = (await tx.bonoQr.aggregate({ where: { lote_id: e.lote_id }, _max: { consecutivo: true } }))._max.consecutivo ?? 0;
  const nuevos = ent.detalle.flatMap((d) => {
    const saldo = saldoLinea({ cantidad: d.cantidad, redimido: cantidadActiva(d.redenciones), vencido: d.vencimiento?.cantidad ?? 0 });
    return Array.from({ length: Math.max(0, saldo - d._count.bonos_qr) }, () => ({ id: randomUUID(), lote_id: e.lote_id, detalle_id: d.id, consecutivo: ++n, creado_por: usuarioId }));
  });
  if (nuevos.length) await tx.bonoQr.createMany({ data: nuevos });
  return { ok: true, datos: nuevos.length };
}

type QrConTodo = NonNullable<Awaited<ReturnType<typeof leerQr>>>;
const leerQr = (id: string) => prisma.bonoQr.findUnique({ where: { id }, include: conTodo });

/** Por qué no se puede redimir hoy un QR que no está usado (null = sí se puede). */
function motivoNoVigente(q: { detalle: QrConTodo["detalle"] }, hoy: string): string | null {
  const e = q.detalle.entrega;
  if (e.estado !== "activa") return "la entrega está anulada.";
  if (e.cerrada_en || estaVencida(dia(e.vence), hoy)) return `está vencido (venció el ${fechaAMD(dia(e.vence))}).`;
  return null;
}

const aTiquete = (q: QrConTodo): BonoQrTiquete => ({
  id: q.id, payload: payloadBono(q.id), cliente: q.lote.cliente.nombre, anio: q.lote.anio, lote: q.lote.numero,
  paquete: q.detalle.paquete.nombre, codigo: codigoBono(q.lote.numero, q.consecutivo), valorParque: q.detalle.valor_parque,
});

/** Lo que ve el cajero al escanear. `corrigeVentaId`: los QR de la venta que se corrige se pueden volver a usar. */
export async function consultarQr(id: string, hoy: string, corrigeVentaId: string | null): Promise<Res<BonoQrTiquete>> {
  const q = await leerQr(id);
  if (!q) return { ok: false, error: "Ese QR no corresponde a ningún bono." };
  const cod = codigoBono(q.lote.numero, q.consecutivo);
  const uso = q.redenciones[0];
  if (uso && !(corrigeVentaId && uso.venta_id === corrigeVentaId)) {
    return { ok: false, error: `El bono ${cod} YA SE USÓ el ${fechaAMD(dia(uso.fecha))}${uso.venta ? ` (venta N.° ${uso.venta.numero_venta})` : ""}.` };
  }
  const no = uso ? null : motivoNoVigente(q, hoy);
  if (no) return { ok: false, error: `El bono ${cod} no se recibe: ${no}` };
  return { ok: true, datos: aTiquete(q) };
}

/**
 * Redime QR dentro de la transacción de la venta: una redención de 1 bono por cada QR. Bloquea entregas y
 * líneas (mismo orden que cierre y anulación) y lee después. Los QR que venían de la venta corregida
 * (`devueltos`) se retoman con su fecha original aunque la entrega ya esté vencida.
 */
export async function redimirQrsTx(tx: Tx, ids: string[], devueltos: RedencionAnulada[], hoy: string, usuarioId: string): Promise<Res<FilaRedencion[]>> {
  const entregas = [...new Set((await tx.bonoQr.findMany({ where: { id: { in: ids } }, select: { detalle: { select: { entrega_id: true } } } })).map((q) => q.detalle.entrega_id))].sort();
  await tx.$queryRaw`SELECT id FROM entregas_bono WHERE id = ANY(${entregas}) ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM entregas_bono_detalle WHERE entrega_id = ANY(${entregas}) ORDER BY id FOR UPDATE`;
  const qrs = new Map((await tx.bonoQr.findMany({ where: { id: { in: ids } }, include: conTodo })).map((q) => [q.id, q]));
  const saldo = new Map<string, number>();
  const filas: (FilaRedencion & { fecha: string; qrId: string; vr: number })[] = [];
  for (const id of ids) {
    const q = qrs.get(id);
    if (!q) return { ok: false, error: "Uno de los QR no corresponde a ningún bono." };
    const d = q.detalle, cod = codigoBono(q.lote.numero, q.consecutivo);
    if (q.redenciones.length) return { ok: false, error: `El bono ${cod} ya se usó. Quítalo del tiquete.` };
    const previa = devueltos.find((x) => x.bonoQrId === id && x.cantidad > 0);
    if (previa) previa.cantidad = 0;
    else {
      const no = motivoNoVigente(q, hoy);
      if (no) return { ok: false, error: `El bono ${cod} no se recibe: ${no}` };
    }
    const queda = saldo.get(d.id) ?? saldoLinea({ cantidad: d.cantidad, redimido: cantidadActiva(d.redenciones), vencido: d.vencimiento?.cantidad ?? 0 });
    if (queda <= 0) return { ok: false, error: `El bono ${cod} no tiene saldo en su entrega.` };
    saldo.set(d.id, queda - 1);
    filas.push({ redencionId: randomUUID(), detalleId: d.id, cantidad: 1, valorParqueUnitario: d.valor_parque, valorRestauranteUnitario: d.valor_restaurante, fecha: previa?.fecha ?? hoy, qrId: id, vr: d.valor_restaurante });
  }
  await tx.redencionBono.createMany({
    data: filas.map((f) => ({ id: f.redencionId, detalle_id: f.detalleId, bono_qr_id: f.qrId, fecha: new Date(`${f.fecha}T00:00:00Z`), cantidad: 1, valor_parque: f.valorParqueUnitario, valor_restaurante: f.vr, creado_por: usuarioId })),
  });
  return { ok: true, datos: filas };
}

/** QR sin usar de una entrega activa, para el PDF y el correo. */
export async function qrsPorEnviar(entregaId: string) {
  const e = await prisma.entregaBono.findUnique({
    where: { id: entregaId },
    include: { lote: { include: { cliente: { select: { nombre: true, email: true } } } } },
  });
  if (!e || e.estado !== "activa" || e.cerrada_en) return null;
  const qs = await prisma.bonoQr.findMany({
    where: { detalle: { entrega_id: entregaId }, redenciones: { none: { anulada: false } } },
    orderBy: { consecutivo: "asc" },
    include: { detalle: { select: { descripcion: true, paquete: { select: { nombre: true } } } } },
  });
  return {
    numero: e.numero, anio: e.lote.anio, lote: e.lote.numero, empresa: e.lote.cliente.nombre, correo: e.lote.cliente.email, vence: dia(e.vence),
    bonos: qs.map((q) => ({ payload: payloadBono(q.id), codigo: codigoBono(e.lote.numero, q.consecutivo), paquete: q.detalle.paquete.nombre, descripcion: q.detalle.descripcion })),
  };
}
