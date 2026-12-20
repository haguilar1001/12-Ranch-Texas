import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { respuestaXlsx, type CeldaExcel } from "@/lib/reportes/xlsx";
import { reporteConsumoDiario } from "@/lib/reportes/inventario";
import { fechaBogota } from "@/lib/tiempo";

// Consumo diario por animal (según dietas vigentes) en Excel: detalle y resumen por alimento.
export async function GET(req: Request) {
  const s = await obtenerSesion();
  if (!s || !(tieneRol(s.rol, "consulta") || puedeOperarGranja(s.rol))) return new Response("No autorizado", { status: 401 });
  const al = new URL(req.url).searchParams.get("al");
  const d = await reporteConsumoDiario(al || null);

  const detalle: CeldaExcel[][] = [["Alimento", "Animal / grupo", "Categoría", "Cabezas", "Peso / día", "Unidad peso", "Unidad compra / día", "Unidad de compra", "$ / día", "$ / mes", "Suplemento"]];
  for (const a of d.alimentos) {
    for (const l of a.lineas) {
      detalle.push([a.alimento.nombre, l.destino, l.categoria, l.cabezas, l.pesoDia, a.unidadPeso, l.compraDia, a.alimento.unidad_medida, l.costoDia, l.costoMes, l.suplemento ? "Sí" : null]);
    }
  }
  detalle.push([]);
  detalle.push(["TOTAL", null, null, null, null, null, null, null, d.costoDia, d.costoMes]);

  const resumen: CeldaExcel[][] = [["Alimento", "Animales o grupos", "Peso / día", "Unidad peso", "Unidad compra / día", "Unidad de compra", "$ / día", "$ / mes", "En bodega", "Días que alcanza"]];
  for (const a of d.alimentos) {
    resumen.push([a.alimento.nombre, a.lineas.length, a.pesoDia, a.unidadPeso, a.compraDia, a.alimento.unidad_medida, a.costoDia, a.costoMes, a.existencia, a.autonomia]);
  }
  resumen.push([]);
  resumen.push(["TOTAL", null, null, null, null, null, d.costoDia, d.costoMes]);

  return respuestaXlsx(
    [{ nombre: "Por alimento", filas: resumen }, { nombre: "Por animal", filas: detalle }],
    `Consumo diario por animal ${fechaBogota()}`,
  );
}
