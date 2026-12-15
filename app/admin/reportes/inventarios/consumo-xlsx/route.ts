import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { respuestaXlsx, type CeldaExcel } from "@/lib/reportes/xlsx";
import { reporteConsumo } from "@/lib/reportes/inventario";
import { fechaBogota } from "@/lib/tiempo";

// Consumo mensual por grupo (según dietas vigentes) en Excel: dos hojas, por grupo y por alimento.
export async function GET(req: Request) {
  const s = await obtenerSesion();
  if (!s || !(tieneRol(s.rol, "consulta") || puedeOperarGranja(s.rol))) return new Response("No autorizado", { status: 401 });
  const agrupar = new URL(req.url).searchParams.get("ag") === "grupo" ? "grupo" : "categoria";
  const d = await reporteConsumo(agrupar);

  const porGrupo: CeldaExcel[][] = [[
    agrupar === "categoria" ? "Categoría" : "Animal / grupo", "Categoría", "Alimento", "Consumo / mes", "Unidad de compra", "Peso / mes", "Unidad", "Costo / mes (COP)",
  ]];
  for (const g of d.grupos) {
    for (const l of g.lineas) {
      porGrupo.push([g.nombre, g.categoria, l.alimento.nombre, l.mesCompra, l.alimento.unidad_medida, l.mesPeso, l.unidadPeso, l.costoMes]);
    }
  }
  porGrupo.push([]);
  porGrupo.push(["TOTAL", null, null, null, null, null, null, d.costoMes]);

  const porAlimento: CeldaExcel[][] = [["Alimento", "Consumo / mes", "Unidad de compra", "Peso / mes", "Unidad", "Costo / mes (COP)"]];
  for (const l of d.porAlimento) porAlimento.push([l.alimento.nombre, l.mesCompra, l.alimento.unidad_medida, l.mesPeso, l.unidadPeso, l.costoMes]);
  porAlimento.push([]);
  porAlimento.push(["TOTAL", null, null, null, null, d.costoMes]);

  return respuestaXlsx(
    [{ nombre: agrupar === "categoria" ? "Por categoría" : "Por animal o grupo", filas: porGrupo }, { nombre: "Por alimento", filas: porAlimento }],
    `Consumo mensual de alimento ${fechaBogota()}`,
  );
}
