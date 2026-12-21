import "dotenv/config";
import { prisma } from "../lib/db";
import { crearVenta } from "../lib/ventas/registrar";
import { anularRedencionesVentaTx, saldosRedimibles, lineasBonos, ingresosPorVencimiento } from "../lib/bonos/bonos-bd";
import type { ContextoVenta, EntradaVenta } from "../lib/ventas/tipos";

// Verificación de la redención de bonos en taquilla (parte 2) contra la BASE LOCAL.
// Crea una empresa, paquetes y lotes de prueba, registra ventas con bonos y revisa: precio desde la
// entrega (FIFO, una línea por valor), manillas, rechazo de vencido / sin saldo / otra empresa /
// pagos que no cuadran (sin dejar redenciones huérfanas), dos cajas a la vez, idempotencia,
// corrección (anula y vuelve a redimir) y anulación (devuelve el saldo). Limpia todo al final.
//
//   npx tsx scripts/verificar-bonos-taquilla.ts

const HOY = "2027-03-15";
const fecha = (s: string) => new Date(`${s}T00:00:00Z`);
let fallas = 0;
function ok(cond: unknown, texto: string) {
  console.log(`  ${cond ? "✓" : "✗"} ${texto}`);
  if (!cond) fallas++;
}

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("Este script solo corre contra la base LOCAL.");
  console.log("\n🎟️  Verificación — bonos empresariales en taquilla\n");

  // Un usuario sin turno abierto (solo puede tener uno): el turno de prueba se borra al final.
  const abiertos = (await prisma.turnoCaja.findMany({ where: { estado: { in: ["abierto", "reabierto"] } }, select: { usuario_id: true } })).map((t) => t.usuario_id);
  const admin = await prisma.usuario.findFirstOrThrow({ where: { id: { notIn: abiertos }, activo: true } });
  const caja = await prisma.caja.findFirstOrThrow();
  const turno = await prisma.turnoCaja.create({ data: { caja_id: caja.id, usuario_id: admin.id, base_inicial: 0, creado_por: admin.id } });
  const ctx: ContextoVenta = { usuarioId: admin.id, usuarioNombre: admin.nombre, usuarioRol: "cajero", turnoId: turno.id, cajaNombre: caja.nombre, hoy: HOY };
  const prepagado = await prisma.medioPago.findUniqueOrThrow({ where: { codigo: "prepagado" } });
  const efectivo = await prisma.medioPago.findUniqueOrThrow({ where: { codigo: "efectivo" } });
  // Un tipo normal que se venda todos los días, sin escaneo ni restricciones, con tarifa > 0.
  const adulto = await prisma.tipoVisitante.findFirstOrThrow({
    where: { activo: true, disponible_dias: "todos", requiere_escaneo: false, solo_administrador: false, codigo: { notIn: ["bono_empresarial", "bebe"] }, tarifas: { some: { vigente_hasta: null, valor: { gt: 0 } } } },
    include: { tarifas: { where: { vigente_hasta: null } } },
  });
  const valorAdulto = adulto.tarifas[0]?.valor ?? 0;

  const sufijo = Date.now().toString().slice(-6);
  const cliente = await prisma.clienteCredito.create({ data: { nombre: `EMPRESA PRUEBA BONOS ${sufijo}`, creado_por: admin.id } });
  const otra = await prisma.clienteCredito.create({ data: { nombre: `OTRA EMPRESA ${sufijo}`, creado_por: admin.id } });
  const paq = await prisma.paqueteBono.create({ data: { nombre: `PRUEBA OPCION 1 ${sufijo}`, creado_por: admin.id } });
  const paqCero = await prisma.paqueteBono.create({ data: { nombre: `PRUEBA CORTESIA ${sufijo}`, creado_por: admin.id } });
  const base = 90000 + Math.floor(Math.random() * 9000);
  const loteA = await prisma.loteBono.create({ data: { anio: 2027, numero: base, cliente_id: cliente.id, creado_por: admin.id } });
  const loteB = await prisma.loteBono.create({ data: { anio: 2027, numero: base + 1, cliente_id: cliente.id, creado_por: admin.id } });
  const loteC = await prisma.loteBono.create({ data: { anio: 2027, numero: base + 2, cliente_id: cliente.id, creado_por: admin.id } });
  const loteD = await prisma.loteBono.create({ data: { anio: 2027, numero: base + 3, cliente_id: cliente.id, creado_por: admin.id } });
  const lotes = [loteA.id, loteB.id, loteC.id, loteD.id];
  const entrega = async (loteId: string, f: string, vence: string, paqueteId: string, cantidad: number, vp: number) =>
    prisma.entregaBono.create({
      data: {
        lote_id: loteId, fecha_entrega: fecha(f), vence: fecha(vence), cantidad_total: cantidad, total_parque: cantidad * vp, total_restaurante: cantidad * 30_000, creado_por: admin.id,
        detalle: { create: [{ paquete_id: paqueteId, cantidad, valor_parque: vp, valor_restaurante: 30_000, creado_por: admin.id }] },
      },
    });
  await entrega(loteA.id, "2027-02-10", "2027-12-31", paq.id, 10, 60_000); // la más nueva primero, para probar el orden
  await entrega(loteA.id, "2027-01-10", "2027-12-31", paq.id, 3, 55_000);
  await entrega(loteA.id, "2027-01-10", "2027-12-31", paqCero.id, 5, 0);
  await entrega(loteB.id, "2027-01-05", "2027-03-14", paq.id, 4, 55_000); // vencido ayer

  try {
  const bonoA = (cantidad: number, paqueteId = paq.id) => ({ clienteId: cliente.id, anio: 2027, lote: loteA.numero, paqueteId, cantidad });
  const venta = (e: Partial<EntradaVenta>): EntradaVenta => ({ lineas: [], pagos: [], ...e });
  const saldoA = async () => (await saldosRedimibles(HOY, cliente.id)).find((s) => s.lote === loteA.numero && s.paqueteId === paq.id)?.saldo ?? 0;
  const redencionesActivas = async () => prisma.redencionBono.count({ where: { detalle: { entrega: { lote_id: { in: lotes } } }, anulada: false } });

  ok((await saldoA()) === 13, "saldo inicial del lote A: 13");
  const fila = (await saldosRedimibles(HOY, cliente.id)).find((s) => s.lote === loteA.numero && s.paqueteId === paq.id)!;
  ok(fila.lineas[0].fechaEntrega === "2027-01-10" && fila.lineas.length === 2, "la lista de la taquilla trae las entregas de la más vieja a la más nueva");
  ok(!(await saldosRedimibles(HOY, cliente.id)).some((s) => s.lote === loteB.numero), "el lote vencido no sale en la lista");

  // 1. Venta mixta: 2 adultos en efectivo + 4 bonos (3 a 55.000 de la entrega vieja + 1 a 60.000).
  const total1 = 3 * 55_000 + 60_000;
  const r1 = await crearVenta(ctx, venta({
    lineas: [{ tipo_visitante_id: adulto.id, cantidad: 2, tipo_linea: "pago" }],
    bonos: [bonoA(4)],
    pagos: [{ medio_pago_id: efectivo.id, monto: 2 * valorAdulto }, { medio_pago_id: prepagado.id, monto: total1 }],
  }));
  ok(r1.ok, `venta mixta con 4 bonos registrada${r1.ok ? "" : `: ${r1.error}`}`);
  if (!r1.ok) throw new Error("No se puede seguir");
  const v1 = await prisma.venta.findUniqueOrThrow({ where: { id: r1.venta_id }, include: { detalle: { include: { manillas: true, tipo_visitante: true, redenciones_bono: true } } } });
  const det1 = v1.detalle.filter((d) => d.tipo_visitante.codigo === "bono_empresarial").sort((a, b) => a.valor_cobrado - b.valor_cobrado);
  ok(det1.length === 2 && det1[0].cantidad === 3 && det1[0].valor_cobrado === 55_000 && det1[1].cantidad === 1 && det1[1].valor_cobrado === 60_000, "FIFO: una línea de 3 × 55.000 y otra de 1 × 60.000 (sin tarifa)");
  ok(det1.every((d) => d.tarifa_id === null && d.valor_lista === d.valor_cobrado), "líneas de bono sin tarifa y sin descuento");
  ok(v1.total_cobrado === v1.detalle.reduce((t, d) => t + d.valor_cobrado * d.cantidad, 0), "el total del encabezado se recalcula del detalle");
  ok(v1.total_cobrado === 2 * valorAdulto + total1, "total = adultos + parte de parque de los bonos");
  ok(det1.reduce((t, d) => t + d.manillas.length, 0) === 4, "una manilla por bono redimido");
  ok(det1.every((d) => d.redenciones_bono.reduce((t, x) => t + x.cantidad, 0) === d.cantidad && d.redenciones_bono.every((x) => x.venta_id === v1.id)), "cada redención queda ligada a su venta y línea");
  ok((await saldoA()) === 9, "saldo del lote A: 9");
  ok((await prisma.logAuditoria.count({ where: { entidad: "venta", entidad_id: v1.id, accion: "redimir_bonos" } })) === 1, "auditoría de la redención");

  // 2. Rechazos (y sin redenciones huérfanas).
  const antes = await redencionesActivas();
  const r2 = await crearVenta(ctx, venta({ bonos: [bonoA(1)], pagos: [{ medio_pago_id: prepagado.id, monto: 1 }] }));
  ok(!r2.ok && /no cuadran/.test(r2.error), "pagos que no cuadran con el valor del bono: rechazada");
  const r3 = await crearVenta(ctx, venta({ bonos: [bonoA(10)], pagos: [{ medio_pago_id: prepagado.id, monto: 600_000 }] }));
  ok(!r3.ok && /Solo quedan 9/.test(r3.error), `más del saldo: rechazada (${r3.ok ? "" : r3.error})`);
  const r4 = await crearVenta(ctx, venta({ bonos: [{ clienteId: cliente.id, anio: 2027, lote: loteB.numero, paqueteId: paq.id, cantidad: 1 }], pagos: [{ medio_pago_id: prepagado.id, monto: 55_000 }] }));
  ok(!r4.ok && /vencido/.test(r4.error), `lote vencido: rechazada (${r4.ok ? "" : r4.error})`);
  const r5 = await crearVenta(ctx, venta({ bonos: [{ ...bonoA(1), clienteId: otra.id }], pagos: [{ medio_pago_id: prepagado.id, monto: 60_000 }] }));
  ok(!r5.ok && /no es de esa empresa/.test(r5.error), "lote de otra empresa: rechazada");
  const r5b = await crearVenta({ ...ctx, hoy: "2028-01-01" }, venta({ bonos: [bonoA(1)], pagos: [{ medio_pago_id: prepagado.id, monto: 60_000 }] }));
  ok(!r5b.ok && /vencido/.test(r5b.error), "el 1-ene del año siguiente el lote ya no se redime");
  ok((await redencionesActivas()) === antes, "ninguna venta rechazada dejó redenciones");

  // 3. Paquete en $ 0: manillas sí, valor no.
  const r6 = await crearVenta(ctx, venta({ bonos: [bonoA(2, paqCero.id)], pagos: [] }));
  ok(r6.ok, "paquete de $ 0 redime sin pagos");
  if (r6.ok) {
    const v6 = await prisma.venta.findUniqueOrThrow({ where: { id: r6.venta_id }, include: { detalle: { include: { manillas: true } } } });
    ok(v6.total_cobrado === 0 && v6.cantidad_asistentes === 2 && v6.detalle[0].manillas.length === 2, "$ 0 y 2 manillas");
  }

  // 4. Dos cajas a la vez por el mismo saldo (quedan 9): 6 + 6 → solo una entra.
  const [c1, c2] = await Promise.all([
    crearVenta(ctx, venta({ bonos: [bonoA(6)], pagos: [{ medio_pago_id: prepagado.id, monto: 360_000 }] })),
    crearVenta(ctx, venta({ bonos: [bonoA(6)], pagos: [{ medio_pago_id: prepagado.id, monto: 360_000 }] })),
  ]);
  ok([c1, c2].filter((x) => x.ok).length === 1, `concurrencia: entra una sola (${[c1, c2].map((x) => (x.ok ? "ok" : x.error)).join(" | ")})`);
  ok((await saldoA()) === 3, "saldo del lote A: 3, nunca negativo");
  const okConc = (c1.ok ? c1 : c2) as { ok: true; venta_id: string };

  // 5. Idempotencia: el mismo intento dos veces no redime dos veces.
  const clave = `prueba-${sufijo}`;
  const i1 = await crearVenta(ctx, venta({ clave_idempotencia: clave, bonos: [bonoA(1)], pagos: [{ medio_pago_id: prepagado.id, monto: 60_000 }] }));
  const i2 = await crearVenta(ctx, venta({ clave_idempotencia: clave, bonos: [bonoA(1)], pagos: [{ medio_pago_id: prepagado.id, monto: 60_000 }] }));
  ok(i1.ok && i2.ok && i2.repetida && i1.venta_id === i2.venta_id, "reintento con la misma llave: devuelve la misma venta");
  ok((await saldoA()) === 2, "saldo del lote A: 2 (no se descontó dos veces)");

  // 6. Corrección de la venta 1 (4 bonos + 2 adultos) a 5 bonos + 1 adulto: la original devuelve sus 4,
  //    la nueva toma 5 en la misma transacción. Con saldo 2 + 4 devueltos = 6, alcanza.
  const total6 = 3 * 55_000 + 2 * 60_000;
  const rc = await crearVenta(ctx, venta({
    lineas: [{ tipo_visitante_id: adulto.id, cantidad: 1, tipo_linea: "pago" }],
    bonos: [bonoA(5)],
    pagos: [{ medio_pago_id: efectivo.id, monto: valorAdulto }, { medio_pago_id: prepagado.id, monto: total6 }],
  }), { ventaId: v1.id, motivo: "PRUEBA DE CORRECCIÓN" });
  ok(rc.ok, `corrección con bonos${rc.ok ? "" : `: ${rc.error}`}`);
  const redV1 = await prisma.redencionBono.findMany({ where: { venta_id: v1.id } });
  ok(redV1.length > 0 && redV1.every((x) => x.anulada), "las redenciones de la original quedaron anuladas (con motivo)");
  ok((await saldoA()) === 1, "saldo del lote A: 1 (2 + 4 devueltos − 5)");
  const rc2 = await crearVenta(ctx, venta({ bonos: [bonoA(1)], pagos: [{ medio_pago_id: prepagado.id, monto: 60_000 }] }), { ventaId: v1.id, motivo: "OTRA VEZ" });
  ok(!rc2.ok && /ya fue anulada o corregida/.test(rc2.error), "corregir otra vez la misma venta: rechazada (no redime dos veces)");
  ok((await saldoA()) === 1, "saldo del lote A sigue en 1");
  // La venta concurrente tiene 6; corregirla a 8 retoma sus 6 y pide 2 nuevos con saldo 1: no alcanza.
  const rc3 = await crearVenta(ctx, venta({ bonos: [bonoA(8)], pagos: [{ medio_pago_id: prepagado.id, monto: 480_000 }] }), { ventaId: okConc.venta_id, motivo: "SUBIR A 8" });
  ok(!rc3.ok && /Solo quedan 1 /.test(rc3.error), `corrección que pide más del saldo (contando lo que devuelve): rechazada (${rc3.ok ? "" : rc3.error})`);
  ok((await prisma.venta.findUniqueOrThrow({ where: { id: okConc.venta_id } })).estado !== "anulada", "…y la original sigue viva con sus bonos (todo o nada)");

  // 7. Anulación: el saldo vuelve.
  const nAnul = await prisma.$transaction((tx) => anularRedencionesVentaTx(tx, okConc.venta_id, "PRUEBA ANULACIÓN", admin.id));
  ok(nAnul >= 1 && (await saldoA()) === 7, "anular la venta devuelve sus 6 bonos al lote (saldo 7)");

  // 8. (revisión 1) Anular una venta cuyos bonos son de una entrega YA CERRADA: pasan a vencido (ingreso).
  //    El cierre se simula solo para esta entrega (cerrarVencidos cerraría también otros datos locales).
  const eC = await entrega(loteC.id, "2027-01-10", "2027-03-20", paq.id, 5, 50_000);
  const bonoL = (lote: number, cantidad: number) => ({ clienteId: cliente.id, anio: 2027, lote, paqueteId: paq.id, cantidad });
  const vC = await crearVenta(ctx, venta({ bonos: [bonoL(loteC.numero, 3)], pagos: [{ medio_pago_id: prepagado.id, monto: 150_000 }] }));
  ok(vC.ok, "venta con 3 bonos del lote C");
  const detC = await prisma.entregaBonoDetalle.findFirstOrThrow({ where: { entrega_id: eC.id } });
  const cerrar = async (entregaId: string, detalleId: string, cantidad: number, vp: number) => {
    await prisma.entregaBono.update({ where: { id: entregaId }, data: { cerrada_en: new Date(), cerrada_por: admin.id } });
    if (cantidad > 0) await prisma.vencimientoBono.create({ data: { detalle_id: detalleId, fecha: fecha("2027-03-20"), cantidad, valor_parque: cantidad * vp, valor_restaurante: cantidad * 30_000, creado_por: admin.id } });
  };
  await cerrar(eC.id, detC.id, 2, 50_000);
  if (vC.ok) await prisma.$transaction((tx) => anularRedencionesVentaTx(tx, vC.venta_id, "PRUEBA ANULAR CERRADA", admin.id));
  const vencC = await prisma.vencimientoBono.findUniqueOrThrow({ where: { detalle_id: detC.id } });
  ok(vencC.cantidad === 5 && vencC.valor_parque === 250_000, `entrega cerrada: los 3 devueltos se suman al vencido (5 × 50.000), fecha = vence (${vencC.cantidad})`);
  const lineaC = (await lineasBonos("2027-03-25", { anio: 2027, lote: loteC.numero }))[0];
  ok(lineaC.saldo === 0 && lineaC.redimido === 0, "y el saldo de la línea queda en 0 (no queda nada colgado)");
  const ing = await ingresosPorVencimiento("2027-03-20", "2027-03-20");
  ok(ing.porEmpresa.find((x) => x.clienteId === cliente.id)?.ingresoParque === 250_000, "ingresosPorVencimiento lo toma como ingreso del parque");

  //    Entrega vencida pero SIN cerrar: el saldo vuelve y el cierre de siempre se lo lleva.
  const eV = await entrega(loteC.id, "2027-01-11", "2027-03-14", paqCero.id, 2, 0);
  const vV = await crearVenta({ ...ctx, hoy: "2027-03-10" }, venta({ bonos: [{ ...bonoL(loteC.numero, 2), paqueteId: paqCero.id }], pagos: [] }));
  ok(vV.ok, "venta del 10-mar con 2 bonos de una entrega que vence el 14-mar");
  if (vV.ok) await prisma.$transaction((tx) => anularRedencionesVentaTx(tx, vV.venta_id, "PRUEBA ANULAR VENCIDA", admin.id));
  const detV = await prisma.entregaBonoDetalle.findFirstOrThrow({ where: { entrega_id: eV.id }, include: { vencimiento: true } });
  const lV = (await lineasBonos(HOY, { anio: 2027, lote: loteC.numero })).find((l) => l.detalleId === detV.id)!;
  ok(!detV.vencimiento && lV.saldo === 2 && lV.estado === "vencido", "vencida sin cerrar: vuelve al saldo (vencido, lo cerrará el cierre)");

  // 9. (revisión 2) Corregir después del vencimiento: retoma lo de la original con su fecha.
  const eD = await entrega(loteD.id, "2027-01-10", "2027-03-20", paq.id, 4, 50_000);
  const detD = await prisma.entregaBonoDetalle.findFirstOrThrow({ where: { entrega_id: eD.id } });
  const vD = await crearVenta(ctx, venta({ bonos: [bonoL(loteD.numero, 3)], pagos: [{ medio_pago_id: prepagado.id, monto: 150_000 }] }));
  ok(vD.ok, "venta del 15-mar con 3 bonos del lote D (vence 20-mar)");
  if (!vD.ok) throw new Error("No se puede seguir");
  const tarde = { ...ctx, hoy: "2027-03-25" };
  const devD = new Map([[detD.id, 3]]);
  const pick = (await saldosRedimibles("2027-03-25", cliente.id, devD)).find((x) => x.lote === loteD.numero);
  ok(pick?.saldo === 3 && pick.lineas[0].retoma === 3, "el selector de la corrección muestra los 3 de la original aunque el lote ya venció (y no el 4.º)");
  const cD = await crearVenta(tarde, venta({ bonos: [bonoL(loteD.numero, 2)], pagos: [{ medio_pago_id: prepagado.id, monto: 100_000 }] }), { ventaId: vD.venta_id, motivo: "BAJAR A 2" });
  ok(cD.ok, `corrección el 25-mar (lote vencido) bajando a 2: entra${cD.ok ? "" : `: ${cD.error}`}`);
  if (!cD.ok) throw new Error("No se puede seguir");
  const redCD = await prisma.redencionBono.findMany({ where: { venta_id: cD.venta_id, anulada: false } });
  ok(redCD.reduce((t, r) => t + r.cantidad, 0) === 2 && redCD.every((r) => r.fecha.toISOString().slice(0, 10) === HOY), "retomadas con la fecha original (15-mar), no como redención nueva");
  const cD2 = await crearVenta(tarde, venta({ bonos: [bonoL(loteD.numero, 3)], pagos: [{ medio_pago_id: prepagado.id, monto: 150_000 }] }), { ventaId: cD.venta_id, motivo: "SUBIR A 3" });
  ok(!cD2.ok && /vencido/.test(cD2.error), "subir a 3 después del vencimiento: el bono de más es redención nueva y se rechaza por vencido");
  await cerrar(eD.id, detD.id, 2, 50_000); // al cierre quedaban 2 sin redimir
  const cD3 = await crearVenta({ ...ctx, hoy: "2027-03-26" }, venta({ bonos: [bonoL(loteD.numero, 1)], pagos: [{ medio_pago_id: prepagado.id, monto: 50_000 }] }), { ventaId: cD.venta_id, motivo: "BAJAR A 1" });
  ok(cD3.ok, `corrección con la entrega ya cerrada bajando a 1: entra${cD3.ok ? "" : `: ${cD3.error}`}`);
  const vencD = await prisma.vencimientoBono.findUniqueOrThrow({ where: { detalle_id: detD.id } });
  const lD = (await lineasBonos("2027-03-26", { anio: 2027, lote: loteD.numero }))[0];
  ok(vencD.cantidad === 3 && lD.redimido === 1 && lD.saldo === 0, "el que soltó la corrección pasó a vencido (2 + 1) y la línea cuadra: 1 redimido + 3 vencidos = 4");
  } finally {
  // ---------------------------------------------------------------- limpieza (solo base local)
  const ventas = await prisma.venta.findMany({ where: { turno_id: turno.id }, select: { id: true } });
  const vids = ventas.map((v) => v.id);
  await prisma.$transaction(async (tx) => {
    await tx.redencionBono.deleteMany({ where: { detalle: { entrega: { lote_id: { in: lotes } } } } });
    await tx.impresion.deleteMany({ where: { manilla: { venta_detalle: { venta_id: { in: vids } } } } });
    await tx.manilla.deleteMany({ where: { venta_detalle: { venta_id: { in: vids } } } });
    await tx.ventaDetalle.deleteMany({ where: { venta_id: { in: vids } } });
    await tx.ventaPago.deleteMany({ where: { venta_id: { in: vids } } });
    await tx.venta.updateMany({ where: { id: { in: vids } }, data: { corrige_venta_id: null } });
    await tx.venta.deleteMany({ where: { id: { in: vids } } });
    await tx.logAuditoria.deleteMany({ where: { entidad: "venta", entidad_id: { in: vids } } });
    await tx.turnoCaja.delete({ where: { id: turno.id } });
    await tx.vencimientoBono.deleteMany({ where: { detalle: { entrega: { lote_id: { in: lotes } } } } });
    await tx.entregaBonoDetalle.deleteMany({ where: { entrega: { lote_id: { in: lotes } } } });
    await tx.entregaBono.deleteMany({ where: { lote_id: { in: lotes } } });
    await tx.loteBono.deleteMany({ where: { id: { in: lotes } } });
    await tx.paqueteBono.deleteMany({ where: { id: { in: [paq.id, paqCero.id] } } });
    await tx.clienteCredito.deleteMany({ where: { id: { in: [cliente.id, otra.id] } } });
  });
  }
  console.log(`\n${fallas === 0 ? "✅ Todo en orden" : `❌ ${fallas} verificación(es) fallaron`} (datos de prueba borrados de la base local)\n`);
  if (fallas) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
