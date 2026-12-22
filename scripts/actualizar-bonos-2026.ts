// Pone al día los bonos 2026 de la app con un Excel actualizado del dueño: descuenta las redenciones que
// el Excel trae y la app no, y carga los lotes que faltaban. Complementa scripts/importar-bonos-2026.ts.
//
//   npx tsx scripts/actualizar-bonos-2026.ts "<ruta.xlsx>" <bonos a descontar> <bonos de lotes nuevos> [--confirmar]
//
// Sin --confirmar solo muestra. Los dos números son lo que se aprobó: si no coinciden, no se guarda nada.
//  · Cada descuento queda como redención SIN venta (esas entradas ya se vendieron en taquilla con los tipos
//    viejos), con la fecha de las últimas filas del Excel de ese lote y paquete.
//  · Volver a correrlo con el mismo Excel no descuenta dos veces: el saldo ya coincide.
//  · Si la taquilla ya redimió bonos de estos lotes en la app, se detiene: podrían estar también en el Excel.
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { prisma } from "../lib/db";
import { fechaBogota } from "../lib/tiempo";
import { crearEntregaBono } from "../lib/bonos/bonos-bd";
import { calcularSaldos, clavePaquete, empresaCoincide, leerLibro, REASIGNAR_REDENCIONES } from "../lib/bonos/importar-2026";

const ANIO = 2026;
const USUARIO = "importacion-bonos-2026";
const args = process.argv.slice(2);
const CONFIRMAR = args.includes("--confirmar");
const [RUTA, A_DESCONTAR, A_CARGAR] = args.filter((a) => !a.startsWith("--"));

async function main() {
  if (!RUTA || !A_CARGAR) throw new Error("Faltan datos: <ruta.xlsx> <bonos a descontar> <bonos de lotes nuevos>");
  const host = new URL(process.env.DATABASE_URL ?? "").hostname;
  console.log(`Base ${["localhost", "127.0.0.1"].includes(host) ? "LOCAL" : "de PRODUCCIÓN"} · ${CONFIRMAR ? "se GUARDA" : "simulación"}`);
  const libro = leerLibro(readFileSync(RUTA));
  const calc = calcularSaldos(libro.ventas, libro.redenciones, ANIO);
  const corte = libro.redenciones.map((r) => r.fecha ?? "").sort().at(-1)!;
  const paqueteReal = (r: { lote: number; paquete: string }) => REASIGNAR_REDENCIONES.find((x) => x.lote === r.lote)?.paquete ?? r.paquete;

  const r = await prisma.$transaction(async (tx) => {
    // Mismo orden de bloqueo que la redención y el cierre: entregas y luego líneas.
    await tx.$queryRaw`SELECT id FROM entregas_bono WHERE creado_por = ${USUARIO} ORDER BY id FOR UPDATE`;
    const ds = await tx.entregaBonoDetalle.findMany({
      where: { entrega: { creado_por: USUARIO, estado: "activa", lote: { anio: ANIO } } },
      include: { paquete: { select: { nombre: true } }, entrega: { select: { id: true, cerrada_en: true, lote: { select: { numero: true } } } }, redenciones: { where: { anulada: false } }, _count: { select: { bonos_qr: true } } },
    });
    await tx.$queryRaw`SELECT id FROM entregas_bono_detalle WHERE id = ANY(${ds.map((d) => d.id)}) ORDER BY id FOR UPDATE`;
    const filas: { id: string; detalle_id: string; fecha: Date; cantidad: number; valor_parque: number; valor_restaurante: number; creado_por: string }[] = [];
    const porEntrega = new Map<string, { lote: number; paquete: string; bonos: number }[]>();
    for (const d of ds) {
      const lote = d.entrega.lote.numero, paquete = clavePaquete(d.paquete.nombre), nombre = `Lote ${lote} ${d.paquete.nombre}`;
      if (d.entrega.cerrada_en) throw new Error(`${nombre}: la entrega ya se cerró por vencimiento.`);
      if (d._count.bonos_qr) throw new Error(`${nombre}: tiene QR.`);
      if (d.redenciones.some((x) => x.creado_por !== USUARIO)) throw new Error(`${nombre}: la taquilla ya redimió bonos en la app; hay que cruzarlo a mano con el Excel.`);
      const x = calc.lotes.find((l) => l.lote === lote)?.lineas.find((l) => l.paquete === paquete);
      if (!x) throw new Error(`${nombre}: ya no está en el Excel.`);
      const saldoApp = d.cantidad - d.redenciones.reduce((t, y) => t + y.cantidad, 0);
      let falta = saldoApp - x.saldo;
      if (falta < 0) throw new Error(`${nombre}: el Excel tiene más saldo (${x.saldo}) que la app (${saldoApp}).`);
      if (falta === 0) continue;
      if (d.valor_parque !== x.valorParque) throw new Error(`${nombre}: el precio del Excel no coincide.`);
      (porEntrega.get(d.entrega.id) ?? porEntrega.set(d.entrega.id, []).get(d.entrega.id)!).push({ lote, paquete: d.paquete.nombre, bonos: falta });
      const ultimas = libro.redenciones.filter((y) => y.lote === lote && paqueteReal(y) === paquete && y.fecha).sort((a, b) => b.fecha!.localeCompare(a.fecha!) || b.fila - a.fila);
      for (const y of ultimas) {
        if (falta === 0) break;
        const n = Math.min(falta, y.cantidad);
        filas.push({ id: randomUUID(), detalle_id: d.id, fecha: new Date(`${y.fecha}T00:00:00Z`), cantidad: n, valor_parque: n * d.valor_parque, valor_restaurante: n * d.valor_restaurante, creado_por: USUARIO });
        falta -= n;
      }
      if (falta) throw new Error(`${nombre}: el Excel no tiene filas para ${falta} bonos.`);
    }
    const total = filas.reduce((t, f) => t + f.cantidad, 0);
    for (const l of [...porEntrega.values()].flat().sort((a, b) => a.lote - b.lote)) console.log(`  − Lote ${l.lote} ${l.paquete}: ${l.bonos}`);
    console.log(`Por descontar: ${total} bonos en ${porEntrega.size} lotes (${filas.length} redenciones).`);
    const porFecha = new Map<string, number>();
    for (const f of filas) { const k = f.fecha.toISOString().slice(0, 10); porFecha.set(k, (porFecha.get(k) ?? 0) + f.cantidad); }
    console.log("  por fecha:", [...porFecha].sort().map(([k, n]) => `${k}: ${n}`).join(" · "));
    if (total !== Number(A_DESCONTAR)) {
      if (total !== 0) throw new Error(`Se aprobaron ${A_DESCONTAR} bonos y salen ${total}: no se guarda nada.`);
      console.log("  El saldo ya coincide con el Excel: nada que descontar.");
    }
    if (CONFIRMAR && filas.length) {
      await tx.redencionBono.createMany({ data: filas });
      await tx.logAuditoria.createMany({ data: [...porEntrega].map(([id, lineas]) => ({ usuario_id: USUARIO, entidad: "entrega_bono", entidad_id: id, accion: "descontar_redenciones_excel", datos_despues: { corte, lineas } })) });
    }
    return total;
  }, { timeout: 60_000, isolationLevel: "ReadCommitted" });

  // Lotes con saldo que no están en la app.
  const existentes = new Set((await prisma.loteBono.findMany({ where: { anio: ANIO }, select: { numero: true } })).map((l) => l.numero));
  const nuevos = calc.lotes.map((l) => ({ ...l, lineas: l.lineas.filter((x) => x.saldo > 0) })).filter((l) => l.lineas.length && !existentes.has(l.lote));
  const bonosNuevos = nuevos.flatMap((l) => l.lineas).reduce((t, x) => t + x.saldo, 0);
  for (const l of nuevos) console.log(`  + Lote ${l.lote} ${l.empresa} · entrega ${l.fechaEntrega} · ${l.lineas.map((x) => `${x.paquete}: ${x.entregado} − ${x.redimido} = ${x.saldo}`).join(", ")}`);
  console.log(`Lotes nuevos: ${nuevos.length} (${bonosNuevos} bonos).`);
  if (nuevos.length && bonosNuevos !== Number(A_CARGAR)) throw new Error(`Se aprobaron ${A_CARGAR} bonos de lotes nuevos y salen ${bonosNuevos}: no se cargan.`);
  if (nuevos.length) {
    const [clientes, paquetes] = await Promise.all([prisma.clienteCredito.findMany({ where: { activo: true } }), prisma.paqueteBono.findMany({ where: { activo: true } })]);
    for (const l of nuevos) {
      const c = clientes.filter((x) => empresaCoincide(l.empresa, x.nombre));
      const lineas = l.lineas.map((x) => ({ paqueteId: paquetes.find((p) => clavePaquete(p.nombre) === x.paquete)?.id, cantidad: x.saldo, descripcion: x.descripcion }));
      if (c.length !== 1 || lineas.some((x) => !x.paqueteId)) throw new Error(`Lote ${l.lote}: no encuentro la empresa o el paquete.`);
      if (!CONFIRMAR) continue;
      const e = await crearEntregaBono({ clienteId: c[0].id, lote: l.lote, fechaEntrega: l.fechaEntrega, vence: null, motivoVence: null, observaciones: `SALDO PENDIENTE CARGADO DEL EXCEL AL ${corte}`, generarCuentaCobrar: false, lineas: lineas.map((x) => ({ ...x, paqueteId: x.paqueteId! })) }, USUARIO, fechaBogota());
      if (!e.ok) throw new Error(`Lote ${l.lote}: ${e.error}`);
    }
  }

  // Comprobación contra el Excel (solo tiene sentido cuando ya se guardó).
  if (CONFIRMAR) {
    const ds = await prisma.entregaBonoDetalle.findMany({ where: { entrega: { creado_por: USUARIO, estado: "activa" } }, include: { paquete: { select: { nombre: true } }, entrega: { select: { lote: { select: { numero: true } } } }, redenciones: { where: { anulada: false }, select: { cantidad: true } } } });
    const app = new Map(ds.map((d) => [`${d.entrega.lote.numero}|${clavePaquete(d.paquete.nombre)}`, { s: d.cantidad - d.redenciones.reduce((t, y) => t + y.cantidad, 0), p: d.valor_parque }]));
    const mal = calc.lotes.flatMap((l) => l.lineas.map((x) => ({ k: `${l.lote}|${x.paquete}`, x }))).filter(({ k, x }) => (app.get(k)?.s ?? 0) !== x.saldo || (x.saldo > 0 && !app.has(k)));
    const s = [...app.values()];
    console.log(`Saldo en la app: ${s.reduce((t, y) => t + y.s, 0)} bonos, parque $ ${s.reduce((t, y) => t + y.s * y.p, 0).toLocaleString("es-CO")} · Excel: ${calc.totales.pendiente}, $ ${calc.totales.parque.toLocaleString("es-CO")} · líneas distintas: ${mal.length}`);
    if (mal.length) process.exitCode = 1;
  } else console.log(`Simulación terminada (${r} por descontar). Nada se guardó.`);
}
main().catch((e) => { console.error("✗", e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
