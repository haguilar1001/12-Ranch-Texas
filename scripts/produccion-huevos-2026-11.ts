// Producción de huevos de noviembre de 2026, de la hoja escrita a mano (huevos recogidos por día).
//
//  · HUEVOS se lleva en ANAQUELES de 30 (así se venden, a $14.000): cada día se carga huevos ÷ 30.
//  · Se anulan las producciones automáticas de noviembre que creó la carga del Excel de ventas
//    ("producción de lo vendido"): ahora está la producción real. Las de feb–oct se quedan.
//  · Cada día lleva clave_carga única: correrlo dos veces no duplica nada.
//
//   npx tsx scripts/produccion-huevos-2026-11.ts               → simulación (no toca la base)
//   npx tsx scripts/produccion-huevos-2026-11.ts --confirmar   → aplica
import "dotenv/config";
import { prisma } from "../lib/db";
import { saldoProducto, type TipoMovProducto } from "../lib/granja/produccion";
import { r3, formatearCantidad } from "../lib/granja/insumos";

const CONFIRMAR = process.argv.includes("--confirmar");
const POR = "produccion-huevos-2026-11";
const POR_CUBETA = 30;

// [día de noviembre, huevos recogidos]
const HOJA: [number, number][] = [
  [1, 80], [2, 75], [3, 76], [4, 79], [5, 77], [6, 74], [7, 75],
  [8, 75], [9, 72], [10, 71], [11, 60], [12, 73], [13, 74], [14, 62],
  [15, 62], [16, 70], [17, 72], [18, 60], [19, 73], [20, 70], [21, 70],
  [22, 65], [23, 60], [24, 60], [25, 65], [26, 70], [27, 56], [28, 64],
];

const dia = (d: number) => new Date(Date.UTC(2026, 10, d));

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  const base = url.includes("localhost") || url.includes("127.0.0.1") ? "LOCAL" : "PRODUCCIÓN";
  console.log(`\n🥚 Producción de huevos · noviembre 2026 · base ${base} · ${CONFIRMAR ? "APLICANDO" : "simulación (no toca nada)"}\n`);

  const huevos = await prisma.productoGranja.findFirst({ where: { nombre: { equals: "HUEVOS", mode: "insensitive" } } });
  if (!huevos) throw new Error("No encontré el producto HUEVOS.");

  const claves = HOJA.map(([d]) => `${POR}|${d}`);
  const ya = new Set((await prisma.movimientoProducto.findMany({ where: { clave_carga: { in: claves } }, select: { clave_carga: true } })).map((x) => x.clave_carga));
  const nuevos = HOJA.filter(([d]) => !ya.has(`${POR}|${d}`));
  const automaticas = await prisma.movimientoProducto.findMany({
    where: { producto_id: huevos.id, tipo: "produccion", anulado: false, motivo: { startsWith: "PRODUCCIÓN DE LO VENDIDO" }, fecha: { gte: dia(1), lt: new Date(Date.UTC(2026, 11, 1)) } },
    select: { id: true, cantidad: true, fecha: true },
  });

  const totalHuevos = nuevos.reduce((t, [, n]) => t + n, 0);
  console.log(`  Unidad de HUEVOS: "${huevos.unidad}" → "anaquel" (30 huevos)`);
  console.log(`  Días a cargar: ${nuevos.length} de ${HOJA.length} (${ya.size} ya estaban) · ${totalHuevos} huevos = ${formatearCantidad(totalHuevos / POR_CUBETA)} anaqueles`);
  console.log(`  Producciones automáticas de noviembre a anular: ${automaticas.length} (${formatearCantidad(automaticas.reduce((t, m) => t + Number(m.cantidad), 0))} anaqueles)`);

  // Cómo queda la existencia.
  const movs = await prisma.movimientoProducto.findMany({ where: { producto_id: huevos.id }, select: { id: true, tipo: true, cantidad: true, fecha: true, creado_en: true, anulado: true } });
  const anular = new Set(automaticas.map((a) => a.id));
  const despues = [
    ...movs.map((m) => ({ ...m, tipo: m.tipo as TipoMovProducto, cantidad: Number(m.cantidad), anulado: m.anulado || anular.has(m.id) })),
    ...nuevos.map(([d, n]) => ({ tipo: "produccion" as const, cantidad: r3(n / POR_CUBETA), fecha: dia(d), anulado: false })),
  ];
  const antes = saldoProducto(movs.map((m) => ({ ...m, tipo: m.tipo as TipoMovProducto, cantidad: Number(m.cantidad) })));
  const saldo = saldoProducto(despues);
  console.log(`  Existencia: ${formatearCantidad(antes)} → ${formatearCantidad(saldo)} anaqueles (≈ ${Math.round(saldo * POR_CUBETA)} huevos)`);
  if (saldo < 0) { console.log("⛔ Quedaría negativa: no se toca nada."); process.exit(1); }

  if (!CONFIRMAR) { console.log("\nSimulación: no se tocó nada. Para aplicar: --confirmar\n"); return; }

  await prisma.$transaction(async (tx) => {
    await tx.productoGranja.update({ where: { id: huevos.id }, data: { unidad: "anaquel", actualizado_por: POR } });
    if (automaticas.length) {
      await tx.movimientoProducto.updateMany({
        where: { id: { in: automaticas.map((a) => a.id) } },
        data: { anulado: true, motivo_anulacion: "REEMPLAZADA POR LA PRODUCCIÓN REAL DE NOVIEMBRE (HOJA DE HUEVOS)", anulado_por: POR, anulado_en: new Date(), actualizado_por: POR },
      });
    }
    for (const [d, n] of nuevos) {
      await tx.movimientoProducto.create({
        data: { producto_id: huevos.id, tipo: "produccion", cantidad: r3(n / POR_CUBETA), fecha: dia(d), motivo: `${n} HUEVOS RECOGIDOS (HOJA DE NOVIEMBRE)`, clave_carga: `${POR}|${d}`, creado_por: POR },
      });
    }
    const todos = await tx.movimientoProducto.findMany({ where: { producto_id: huevos.id }, select: { tipo: true, cantidad: true, fecha: true, creado_en: true, anulado: true } });
    const final = saldoProducto(todos.map((m) => ({ ...m, tipo: m.tipo as TipoMovProducto, cantidad: Number(m.cantidad) })));
    if (final < 0) throw new Error(`La existencia quedaría en ${final}`);
    await tx.productoGranja.update({ where: { id: huevos.id }, data: { existencia: final, actualizado_por: POR } });
    await tx.logAuditoria.create({
      data: { entidad: "producto_granja", entidad_id: huevos.id, accion: "carga_produccion", datos_despues: { dias: nuevos.length, huevos: totalHuevos, anuladas: automaticas.length, unidad: "anaquel", existencia: final } },
    });
  }, { timeout: 120_000, maxWait: 20_000 });
  console.log(`\n✅ Listo: ${nuevos.length} días cargados, ${automaticas.length} producciones automáticas anuladas.\n`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
