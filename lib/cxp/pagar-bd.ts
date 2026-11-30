import type { Tx } from "@/lib/db";

// Registrar y anular pagos de facturas dentro de una transacción. Un pago crea el egreso en la
// cuenta de tesorería y marca la factura "pagado" cuando el saldo llega a cero.

const aFecha = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T00:00:00Z`);

export async function registrarPagoTx(
  tx: Tx,
  p: { gastoId: string; cuentaId: string; fecha: string; valor: number; referencia?: string | null; usuarioId: string; saldoAntes: number; proveedor: string; descripcion: string; numero?: string | null },
) {
  const mov = await tx.movimientoTesoreria.create({
    data: {
      cuenta_id: p.cuentaId, tipo: "egreso", categoria: "pago_proveedor", fecha: aFecha(p.fecha), valor: p.valor,
      concepto: `${p.valor < p.saldoAntes ? "ABONO" : "PAGO"} ${p.numero ? `FACTURA ${p.numero} ` : ""}${p.descripcion}`.slice(0, 190),
      tercero: p.proveedor, referencia: p.referencia ?? null, creado_por: p.usuarioId,
    },
  });
  const pago = await tx.pagoProveedor.create({
    data: { gasto_id: p.gastoId, cuenta_id: p.cuentaId, fecha: aFecha(p.fecha), valor: p.valor, referencia: p.referencia ?? null, movimiento_tesoreria_id: mov.id, creado_por: p.usuarioId },
  });
  if (p.valor >= p.saldoAntes) {
    await tx.gasto.update({ where: { id: p.gastoId }, data: { estado: "pagado", pagado_en: aFecha(p.fecha), fecha_programada: null, cuenta_programada_id: null, actualizado_por: p.usuarioId } });
  }
  return pago;
}

/** Anula un pago y su movimiento de tesorería; la factura vuelve a quedar pendiente. */
export async function anularPagoTx(tx: Tx, pagoId: string, motivo: string, usuarioId: string) {
  const pago = await tx.pagoProveedor.findUnique({ where: { id: pagoId } });
  if (!pago || pago.anulado) return null;
  const marca = { anulado: true, motivo_anulacion: motivo.toUpperCase(), anulado_por: usuarioId, anulado_en: new Date(), actualizado_por: usuarioId };
  await tx.pagoProveedor.update({ where: { id: pagoId }, data: marca });
  await tx.movimientoTesoreria.updateMany({ where: { id: pago.movimiento_tesoreria_id, anulado: false }, data: marca });
  await tx.gasto.updateMany({ where: { id: pago.gasto_id, estado: "pagado" }, data: { estado: "pendiente", pagado_en: null, actualizado_por: usuarioId } });
  return pago;
}
