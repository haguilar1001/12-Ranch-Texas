import "dotenv/config";
import { prisma } from "../lib/db";
import { crearVenta } from "../lib/ventas/registrar";
import { anularRedencionesVentaTx, crearEntregaBono, saldosRedimibles } from "../lib/bonos/bonos-bd";
import { consultarQr, generarQrsTx, qrsPorEnviar } from "../lib/bonos/qr-bd";
import { leerPayloadBono } from "../lib/bonos/qr";
import type { ContextoVenta, EntradaVenta } from "../lib/ventas/tipos";

// Verificación de los QR de bonos contra la BASE LOCAL: un QR = un bono, un solo uso, también con dos
// cajas a la vez, al corregir y al anular. Limpia todo al final.
//   npx tsx scripts/verificar-bonos-qr.ts

const HOY = "2027-03-15";
let fallas = 0;
const ok = (c: unknown, t: string) => { console.log(`  ${c ? "✓" : "✗"} ${t}`); if (!c) fallas++; };

async function main() {
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("Este script solo corre contra la base LOCAL.");
  const abiertos = (await prisma.turnoCaja.findMany({ where: { estado: { in: ["abierto", "reabierto"] } }, select: { usuario_id: true } })).map((t) => t.usuario_id);
  const u = await prisma.usuario.findFirstOrThrow({ where: { id: { notIn: abiertos }, activo: true } });
  const caja = await prisma.caja.findFirstOrThrow();
  const pre = await prisma.medioPago.findUniqueOrThrow({ where: { codigo: "prepagado" } });
  const suf = Date.now().toString().slice(-6);
  const turno = await prisma.turnoCaja.create({ data: { caja_id: caja.id, usuario_id: u.id, base_inicial: 0, creado_por: u.id } });
  const cli = await prisma.clienteCredito.create({ data: { nombre: `EMPRESA PRUEBA QR ${suf}`, creado_por: u.id } });
  const paq = await prisma.paqueteBono.create({ data: { nombre: `PRUEBA QR ${suf}`, creado_por: u.id, valores: { create: { valor_parque: 50_000, valor_restaurante: 0, vigente_desde: new Date("2027-01-01T00:00:00Z") } } } });
  const loteIds: string[] = [];
  const ctx: ContextoVenta = { usuarioId: u.id, usuarioNombre: u.nombre, usuarioRol: "cajero", turnoId: turno.id, cajaNombre: caja.nombre, hoy: HOY };
  const vender = (qrs: string[], extra: Partial<EntradaVenta> = {}, corr?: { ventaId: string; motivo: string }, hoy = HOY) =>
    crearVenta({ ...ctx, hoy }, { lineas: [], bonos_qr: qrs, pagos: [{ medio_pago_id: pre.id, monto: qrs.length * 50_000 }], ...extra }, corr);
  const entregar = async (cantidad: number, conQr: boolean, vence: string | null = null) => {
    const r = await crearEntregaBono({ clienteId: cli.id, lote: null, fechaEntrega: "2027-02-01", vence, motivoVence: vence ? "PRUEBA DE VENCE" : null, lineas: [{ paqueteId: paq.id, cantidad }], generarCuentaCobrar: false, conQr }, u.id, HOY);
    if (!r.ok) throw new Error(r.error);
    loteIds.push(r.datos.loteId);
    return r.datos;
  };
  const activas = () => prisma.redencionBono.count({ where: { detalle: { entrega: { lote_id: { in: loteIds } } }, anulada: false } });
  try {
    const e = await entregar(6, true);
    const q = (await qrsPorEnviar(e.id))!.bonos;
    ok(q.length === 6 && new Set(q.map((x) => x.payload)).size === 6 && q[5].codigo === `${e.lote}-0006`, `6 bonos = 6 QR distintos (${q[0].codigo} a ${q[5].codigo})`);
    const rep = await prisma.$transaction((tx) => generarQrsTx(tx, e.id, u.id));
    ok(rep.ok && rep.datos === 0, "generar otra vez no duplica");
    ok(!(await saldosRedimibles(HOY, cli.id)).some((s) => s.lote === e.lote), "un lote con QR no sale en «Bono sin QR»");
    const man = await vender([], { bonos: [{ clienteId: cli.id, anio: 2027, lote: e.lote, paqueteId: paq.id, cantidad: 1 }], pagos: [{ medio_pago_id: pre.id, monto: 50_000 }] });
    ok(!man.ok && /QR/.test(man.error), "por lote: rechazado (el servidor también lo exige)");

    const p = q.map((x) => x.payload), id = (i: number) => leerPayloadBono(p[i])!;
    const v1 = await vender([p[0], p[1]]);
    ok(v1.ok, `venta con 2 QR${v1.ok ? "" : `: ${v1.error}`}`);
    if (!v1.ok) return;
    const vd = await prisma.venta.findUniqueOrThrow({ where: { id: v1.venta_id }, include: { detalle: { include: { manillas: true } } } });
    ok(vd.total_cobrado === 100_000 && vd.detalle.flatMap((d) => d.manillas).length === 2, "$ 100.000 y 2 manillas");
    const c = await consultarQr(id(0), HOY, null);
    ok(!c.ok && /YA SE USÓ/.test(c.error), `escanear uno usado: ${c.ok ? "" : c.error}`);
    const v2 = await vender([p[0], p[2]]);
    ok(!v2.ok && (await activas()) === 2, "venta con uno usado y uno bueno: rechazada completa, el bueno sigue libre");
    ok(!(await vender([p[2], p[2]])).ok, "el mismo QR dos veces en el tiquete: rechazada");
    ok(!(await vender([p[2].slice(0, -1) + (p[2].endsWith("0") ? "1" : "0")])).ok, "QR alterado: rechazada");
    const par = await Promise.all([vender([p[2]]), vender([p[2]])]);
    ok(par.filter((r) => r.ok).length === 1 && (await activas()) === 3, `dos cajas a la vez con el mismo QR: entra una sola (${par.map((r) => (r.ok ? "ok" : r.error)).join(" | ")})`);

    const c1 = await vender([p[0], p[3]], {}, { ventaId: v1.venta_id, motivo: "PRUEBA CORRECCIÓN" });
    ok(c1.ok, `corrección: conserva un QR, suelta otro y suma uno${c1.ok ? "" : `: ${c1.error}`}`);
    ok((await consultarQr(id(1), HOY, null)).ok, "el QR que soltó la corrección quedó libre");
    ok((await qrsPorEnviar(e.id))!.bonos.length === 3, "el PDF solo trae los 3 sin usar");
    if (c1.ok) {
      const cv = await vender([p[0]], {}, { ventaId: c1.venta_id, motivo: "PRUEBA VENCIDA" }, "2028-01-05");
      ok(cv.ok, `corregir después de vencido: el mismo QR se conserva${cv.ok ? "" : `: ${cv.error}`}`);
      if (cv.ok) {
        const nuevo = await vender([p[0], p[4]], {}, { ventaId: cv.venta_id, motivo: "PRUEBA VENCIDA 2" }, "2028-01-05");
        ok(!nuevo.ok && /vencido/.test(nuevo.error), "…pero no deja sumar un QR nuevo ya vencido");
        await prisma.$transaction((tx) => anularRedencionesVentaTx(tx, cv.venta_id, "PRUEBA ANULAR", u.id));
        ok((await consultarQr(id(0), HOY, null)).ok, "anular la venta deja el QR libre otra vez");
      }
    }

    const ev = await entregar(1, true, "2027-03-14");
    const qv = (await qrsPorEnviar(ev.id))!.bonos[0].payload;
    ok(!(await vender([qv])).ok, "QR vencido ayer: rechazado");

    const es = await entregar(4, false);
    const vs = await vender([], { bonos: [{ clienteId: cli.id, anio: 2027, lote: es.lote, paqueteId: paq.id, cantidad: 1 }], pagos: [{ medio_pago_id: pre.id, monto: 50_000 }] });
    ok(vs.ok, "lote sin QR: se redime por lote como siempre");
    const g = await prisma.$transaction((tx) => generarQrsTx(tx, es.id, u.id));
    ok(g.ok && g.datos === 3, "generar QR después: solo para los 3 que quedan");
    if (vs.ok) {
      await prisma.$transaction((tx) => anularRedencionesVentaTx(tx, vs.venta_id, "PRUEBA", u.id));
      const g2 = await prisma.$transaction((tx) => generarQrsTx(tx, es.id, u.id));
      ok(g2.ok && g2.datos === 1, "si se anula aquella venta, se genera el QR que falta");
    }
  } finally {
    const vids = (await prisma.venta.findMany({ where: { turno_id: turno.id }, select: { id: true } })).map((v) => v.id);
    const ents = (await prisma.entregaBono.findMany({ where: { lote_id: { in: loteIds } }, select: { id: true } })).map((x) => x.id);
    await prisma.$transaction(async (tx) => {
      await tx.redencionBono.deleteMany({ where: { detalle: { entrega_id: { in: ents } } } });
      await tx.bonoQr.deleteMany({ where: { lote_id: { in: loteIds } } });
      await tx.impresion.deleteMany({ where: { manilla: { venta_detalle: { venta_id: { in: vids } } } } });
      await tx.manilla.deleteMany({ where: { venta_detalle: { venta_id: { in: vids } } } });
      await tx.ventaDetalle.deleteMany({ where: { venta_id: { in: vids } } });
      await tx.ventaPago.deleteMany({ where: { venta_id: { in: vids } } });
      await tx.venta.updateMany({ where: { id: { in: vids } }, data: { corrige_venta_id: null } });
      await tx.venta.deleteMany({ where: { id: { in: vids } } });
      await tx.turnoCaja.delete({ where: { id: turno.id } });
      await tx.entregaBonoDetalle.deleteMany({ where: { entrega_id: { in: ents } } });
      await tx.entregaBono.deleteMany({ where: { id: { in: ents } } });
      await tx.loteBono.deleteMany({ where: { id: { in: loteIds } } });
      await tx.paqueteBonoValor.deleteMany({ where: { paquete_id: paq.id } });
      await tx.paqueteBono.delete({ where: { id: paq.id } });
      await tx.clienteCredito.delete({ where: { id: cli.id } });
      await tx.logAuditoria.deleteMany({ where: { entidad_id: { in: [...vids, ...ents] } } });
    });
  }
  console.log(fallas ? `\n❌ ${fallas} falla(s)` : "\n✅ Todo en orden (datos de prueba borrados de la base local)");
  if (fallas) process.exitCode = 1;
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
