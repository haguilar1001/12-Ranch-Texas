// HUEVOS pasa de anaqueles de 30 a UNIDADES (huevos). Cada movimiento se multiplica por 30 y queda
// en huevos enteros (2,667 anaqueles → 80 huevos; 0,667 → 20). El precio de las ventas sigue siendo
// por anaquel y el valor en pesos no cambia. Si ya está en huevos, no hace nada.
//
//   npx tsx scripts/huevos-a-unidades.ts               → simulación (no toca la base)
//   npx tsx scripts/huevos-a-unidades.ts --confirmar   → aplica
import "dotenv/config";
import { prisma } from "../lib/db";
import { saldoProducto, type TipoMovProducto } from "../lib/granja/produccion";

const CONFIRMAR = process.argv.includes("--confirmar");
const POR = "huevos-a-unidades";

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  const base = url.includes("localhost") || url.includes("127.0.0.1") ? "LOCAL" : "PRODUCCIÓN";
  console.log(`\n🥚 HUEVOS a unidades · base ${base} · ${CONFIRMAR ? "APLICANDO" : "simulación (no toca nada)"}\n`);

  const h = await prisma.productoGranja.findFirst({ where: { nombre: { equals: "HUEVOS", mode: "insensitive" } } });
  if (!h) throw new Error("No encontré el producto HUEVOS.");
  if (h.unidad === "huevo") { console.log("Ya está en huevos: no hay nada que hacer.\n"); return; }
  if (!["anaquel", "cubeta"].includes(h.unidad)) throw new Error(`Unidad inesperada: ${h.unidad}`);

  const movs = await prisma.movimientoProducto.findMany({ where: { producto_id: h.id }, orderBy: [{ fecha: "asc" }, { creado_en: "asc" }] });
  const cambios = movs.map((m) => {
    const exacto = Number(m.cantidad) * 30;
    const huevos = Math.round(exacto);
    return { id: m.id, tipo: m.tipo, antes: Number(m.cantidad), huevos, desfase: Math.abs(exacto - huevos), m };
  });
  const raros = cambios.filter((c) => c.desfase > 0.05);
  if (raros.length) {
    console.log("⛔ Hay cantidades que no dan huevos enteros; no se toca nada:");
    for (const r of raros) console.log(`   ${r.m.fecha.toISOString().slice(0, 10)} ${r.tipo} ${r.antes} anaqueles = ${r.antes * 30} huevos`);
    process.exit(1);
  }
  const porTipo = new Map<string, { n: number; huevos: number }>();
  for (const c of cambios.filter((x) => !x.m.anulado)) {
    const t = porTipo.get(c.tipo) ?? { n: 0, huevos: 0 };
    porTipo.set(c.tipo, { n: t.n + 1, huevos: t.huevos + c.huevos });
  }
  for (const [t, v] of porTipo) console.log(`  ${t.padEnd(16)} ${String(v.n).padStart(4)} movimientos · ${v.huevos.toLocaleString("es-CO")} huevos`);
  const saldo = saldoProducto(cambios.map((c) => ({ tipo: c.tipo as TipoMovProducto, cantidad: c.huevos, fecha: c.m.fecha, creado_en: c.m.creado_en, anulado: c.m.anulado })));
  console.log(`\n  Existencia: ${Number(h.existencia)} anaqueles → ${saldo.toLocaleString("es-CO")} huevos`);
  if (saldo < 0) { console.log("⛔ Quedaría negativa."); process.exit(1); }

  if (!CONFIRMAR) { console.log("\nSimulación: no se tocó nada. Para aplicar: --confirmar\n"); return; }

  await prisma.$transaction(async (tx) => {
    for (const c of cambios) await tx.movimientoProducto.update({ where: { id: c.id }, data: { cantidad: c.huevos, actualizado_por: POR } });
    await tx.productoGranja.update({ where: { id: h.id }, data: { unidad: "huevo", existencia: saldo, actualizado_por: POR } });
    await tx.logAuditoria.create({
      data: { entidad: "producto_granja", entidad_id: h.id, accion: "cambio_unidad", datos_antes: { unidad: h.unidad, existencia: Number(h.existencia) }, datos_despues: { unidad: "huevo", existencia: saldo, movimientos: cambios.length } },
    });
  }, { timeout: 180_000, maxWait: 20_000 });
  console.log(`\n✅ Listo: ${cambios.length} movimientos pasados a huevos. Existencia: ${saldo} huevos.\n`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
