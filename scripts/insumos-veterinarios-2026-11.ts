// Inventario del botiquín veterinario (insumos médicos y medicamentos) desde el Excel
// "Insumos_y_Medicamentos_de_Uso_Veterinario". Pasa por las MISMAS reglas que Configuración →
// Subir archivos → Insumos de granja: si el nombre ya existe lo actualiza, si no lo crea, y la
// cantidad contada queda como saldo inicial (o ajuste) en el kardex de cada insumo.
//
//   npx tsx scripts/insumos-veterinarios-2026-11.ts <archivo.xlsx>               → simulación
//   npx tsx scripts/insumos-veterinarios-2026-11.ts <archivo.xlsx> --confirmar   → aplica
import "dotenv/config";
import * as XLSX from "xlsx";
import { prisma } from "../lib/db";
import { DEFS, leerCatalogo } from "../lib/catalogos/importar";
import { existentesDe, aplicarCarga } from "../lib/catalogos/carga-bd";
import { normalizar, type Celda } from "../lib/equipos/importar";

const CONFIRMAR = process.argv.includes("--confirmar");
const ARCHIVO = process.argv.slice(2).find((a) => !a.startsWith("--"));
const POR = "insumos-veterinarios-2026-11";

// Unidad del Excel (plural) → unidad de la app.
const UNIDAD: Record<string, string> = {
  unidades: "unidad", sobres: "sobre", cajas: "caja", frascos: "frasco", gramos: "g",
  tubos: "tubo", ampollas: "ampolla", viales: "vial", blisteres: "blíster",
};

async function main() {
  if (!ARCHIVO) throw new Error("Falta la ruta del Excel.");
  const url = process.env.DATABASE_URL ?? "";
  const base = url.includes("localhost") || url.includes("127.0.0.1") ? "LOCAL" : "PRODUCCIÓN";
  console.log(`\n💉 Botiquín veterinario · base ${base} · ${CONFIRMAR ? "APLICANDO" : "simulación (no toca nada)"}\n`);

  const libro = XLSX.readFile(ARCHIVO);
  const hoja = libro.Sheets[libro.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json<Celda[]>(hoja, { header: 1, raw: true, defval: null });
  const iEnc = filas.findIndex((f) => f.some((c) => normalizar(String(c ?? "")) === "codigo"));
  const enc = filas[iEnc].map((c) => normalizar(String(c ?? "")));
  const col = (t: string) => enc.findIndex((c) => c.startsWith(t));
  const [cCod, cTipo, cCat, cProd, cPres, cCant, cUni, cEst] = ["codigo", "tipo", "categoria", "producto", "presentacion", "cantidad", "unidad", "estado"].map(col);

  // Filas en el formato de la plantilla de insumos.
  const datos: Celda[][] = [DEFS.insumos.columnas.map((c) => (c.obligatoria ? `${c.titulo} *` : c.titulo))];
  const sinUnidad: string[] = [];
  for (const f of filas.slice(iEnc + 1)) {
    const codigo = String(f[cCod] ?? "").trim();
    if (!/^[A-Z]{3}-\d{3}$/.test(codigo)) continue; // salta la fila de totales
    const uni = UNIDAD[normalizar(String(f[cUni] ?? ""))];
    if (!uni) sinUnidad.push(`${codigo} ${f[cUni]}`);
    const estado = String(f[cEst] ?? "").trim();
    const obs = [f[cCat], f[cPres], estado && normalizar(estado) !== "completo" ? estado : null, "Inventario físico del 29/11/2026"].filter(Boolean).join(" · ");
    datos.push([
      String(f[cProd]).trim(), codigo,
      normalizar(String(f[cTipo])) === "medicamento" ? "Medicamentos" : "Insumos médicos",
      uni ?? String(f[cUni]), null, f[cCant] as number, obs,
    ]);
  }
  if (sinUnidad.length) throw new Error(`Unidades que no reconozco: ${sinUnidad.join(", ")}`);

  const lectura = leerCatalogo("insumos", datos, await existentesDe("insumos"));
  console.log(`  Filas leídas: ${datos.length - 1} · nuevos: ${lectura.nuevos.length} · se actualizan: ${lectura.actualizar.length} · errores: ${lectura.errores.length}`);
  for (const e of lectura.errores) console.log(`  ⛔ fila ${e.fila}: ${e.errores.join(" ")}`);
  for (const f of [...lectura.nuevos, ...lectura.actualizar]) {
    console.log(`   ${String(f.datos.codigo ?? "").padEnd(8)} ${f.nombre.padEnd(34)} ${String(f.datos.categoria ?? "").padEnd(14)} ${String(f.existencia ?? "").padStart(5)} ${f.datos.unidad ?? ""}`);
  }
  if (lectura.errores.length || lectura.faltanColumnas.length) { console.log("\nNo se tocó nada.\n"); process.exit(1); }
  if (!CONFIRMAR) { console.log("\nSimulación: no se tocó nada. Para aplicar: --confirmar\n"); return; }

  const r = await prisma.$transaction((tx) => aplicarCarga(tx, "insumos", lectura.nuevos, lectura.actualizar, POR), { timeout: 180_000, maxWait: 20_000 });
  await prisma.logAuditoria.create({ data: { entidad: "insumos", entidad_id: "carga_excel", accion: "carga_masiva", datos_despues: { archivo: ARCHIVO, ...r } } });
  console.log(`\n✅ Listo: ${r.creados} creados y ${r.actualizados} actualizados.\n`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
