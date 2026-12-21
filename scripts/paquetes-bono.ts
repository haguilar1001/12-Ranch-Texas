// Catálogo de paquetes de bonos empresariales con su valor de parque y de restaurante.
//
// Idempotente: crea el paquete si no existe y le pone valor solo si no tiene ninguno. Si ya tiene
// un valor distinto, NO lo sobrescribe (los valores tienen vigencia: el cambio se hace desde la
// pantalla del catálogo, que cierra el vigente y abre otro); solo lo avisa.
//
//   npm run bonos:paquetes                → muestra qué haría
//   npm run bonos:paquetes -- --confirmar → lo hace
import "dotenv/config";
import { prisma } from "../lib/db";

const CONFIRMAR = process.argv.includes("--confirmar");
/** Desde cuándo rigen los valores iniciales (los del cuadro 2026, que siguen en 2027 hasta que cambien). */
const VIGENTE_DESDE = "2026-01-01";
const cop = (n: number) => "$ " + n.toLocaleString("es-CO");

const PAQUETES: { nombre: string; parque: number; restaurante: number }[] = [
  { nombre: "OPCION 1 ADULTO", parque: 55_000, restaurante: 33_000 },
  { nombre: "OPCION 4 NIÑOS", parque: 55_000, restaurante: 30_000 },
  { nombre: "OPCION 3 PLATINO", parque: 45_000, restaurante: 0 },
  { nombre: "ENTRADA NIÑO", parque: 54_000, restaurante: 25_000 },
  { nombre: "ENTRADA ADULTO", parque: 54_000, restaurante: 36_000 },
  { nombre: "ENTRADA PLATINO", parque: 55_000, restaurante: 33_000 },
  { nombre: "ENTRADA PLATINO 2", parque: 45_000, restaurante: 0 },
  { nombre: "CORTESIA", parque: 0, restaurante: 0 },
  { nombre: "REDENCIONES EVENTOS", parque: 0, restaurante: 0 },
];

async function main() {
  console.log(CONFIRMAR ? "Aplicando catálogo de paquetes…" : "Simulación (agrega --confirmar para guardar):");
  for (const [i, p] of PAQUETES.entries()) {
    const ya = await prisma.paqueteBono.findUnique({ where: { nombre: p.nombre }, include: { valores: { orderBy: { vigente_desde: "desc" } } } });
    if (!ya) {
      console.log(`  + ${p.nombre}: parque ${cop(p.parque)} · restaurante ${cop(p.restaurante)}`);
      if (CONFIRMAR) {
        const n = await prisma.paqueteBono.create({ data: { nombre: p.nombre, orden: i + 1, creado_por: "seed" } });
        await prisma.paqueteBonoValor.create({
          data: { paquete_id: n.id, valor_parque: p.parque, valor_restaurante: p.restaurante, vigente_desde: new Date(`${VIGENTE_DESDE}T00:00:00Z`), motivo_cambio: "Valor inicial del catálogo", creado_por: "seed" },
        });
      }
      continue;
    }
    const v = ya.valores[0];
    if (!v) {
      console.log(`  ~ ${p.nombre}: existe sin valor → se le pone parque ${cop(p.parque)} · restaurante ${cop(p.restaurante)}`);
      if (CONFIRMAR) {
        await prisma.paqueteBonoValor.create({
          data: { paquete_id: ya.id, valor_parque: p.parque, valor_restaurante: p.restaurante, vigente_desde: new Date(`${VIGENTE_DESDE}T00:00:00Z`), motivo_cambio: "Valor inicial del catálogo", creado_por: "seed" },
        });
      }
    } else if (v.valor_parque !== p.parque || v.valor_restaurante !== p.restaurante) {
      console.log(`  ! ${p.nombre}: tiene parque ${cop(v.valor_parque)} · restaurante ${cop(v.valor_restaurante)} (distinto al cuadro). No se toca.`);
    } else {
      console.log(`  = ${p.nombre}: ya está.`);
    }
  }
}

main().finally(() => prisma.$disconnect());
