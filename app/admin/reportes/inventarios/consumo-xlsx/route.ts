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

  // Cuadros grupos × alimentos: cantidad en unidad de compra y valorizado.
  const cols = d.porAlimento;
  const titulo = agrupar === "categoria" ? "Categoría" : "Animal / grupo";
  const cantidad: CeldaExcel[][] = [[titulo, ...cols.map((l) => `${l.alimento.nombre} (${l.mesCompra === null ? l.unidadPeso : l.alimento.unidad_medida})`)]];
  const valor: CeldaExcel[][] = [[titulo, ...cols.map((l) => l.alimento.nombre), "TOTAL"]];
  for (const g of d.grupos) {
    const de = (id: string) => g.lineas.find((l) => l.alimentoId === id);
    cantidad.push([g.nombre, ...cols.map((l) => { const x = de(l.alimentoId); return x ? (l.mesCompra === null ? x.mesPeso : x.mesCompra) : null; })]);
    valor.push([g.nombre, ...cols.map((l) => de(l.alimentoId)?.costoMes ?? null), g.costoMes]);
  }
  cantidad.push(["TOTAL", ...cols.map((l) => (l.mesCompra === null ? l.mesPeso : l.mesCompra))]);
  valor.push(["TOTAL", ...cols.map((l) => l.costoMes), d.costoMes]);

  // Por categorías: alimentos en filas, categorías en columnas (siempre por categoría).
  const dc = agrupar === "categoria" ? d : await reporteConsumo("categoria");
  const cats = dc.grupos;
  const cantCat: CeldaExcel[][] = [["Alimento", "Unidad", ...cats.map((g) => g.nombre), "TOTAL"]];
  const valCat: CeldaExcel[][] = [["Alimento", ...cats.map((g) => g.nombre), "TOTAL"]];
  for (const l of dc.porAlimento) {
    const q = (x: { mesCompra: number | null; mesPeso: number } | undefined) => (x ? (l.mesCompra === null ? x.mesPeso : x.mesCompra) : null);
    cantCat.push([l.alimento.nombre, l.mesCompra === null ? l.unidadPeso : l.alimento.unidad_medida, ...cats.map((g) => q(g.lineas.find((x) => x.alimentoId === l.alimentoId))), q(l)]);
    valCat.push([l.alimento.nombre, ...cats.map((g) => g.lineas.find((x) => x.alimentoId === l.alimentoId)?.costoMes ?? null), l.costoMes]);
  }
  cantCat.push(["TOTAL ($)", null, ...cats.map((g) => g.costoMes), dc.costoMes]);
  valCat.push(["TOTAL", ...cats.map((g) => g.costoMes), dc.costoMes]);

  return respuestaXlsx(
    [
      { nombre: "Categorías cantidad", filas: cantCat },
      { nombre: "Categorías valorizado", filas: valCat },
      { nombre: "Cuadro cantidad", filas: cantidad },
      { nombre: "Cuadro valorizado", filas: valor },
      { nombre: agrupar === "categoria" ? "Por categoría" : "Por animal o grupo", filas: porGrupo },
      { nombre: "Por alimento", filas: porAlimento },
    ],
    `Consumo mensual de alimento ${fechaBogota()}`,
  );
}
