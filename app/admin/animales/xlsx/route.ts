import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { respuestaXlsx, type CeldaExcel } from "@/lib/reportes/xlsx";
import { racionesConCalculo } from "@/lib/reportes/inventario";
import { fechaAMD, fechaBogota } from "@/lib/tiempo";

// Exporta el inventario de animales a Excel con el MISMO filtro que se ve en pantalla
// (?buscar=&categoria=&recinto=&verCero=1). Una fila por grupo o animal, con su costo de dieta.

const sinTildes = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export async function GET(req: Request) {
  const s = await obtenerSesion();
  if (!s || !(tieneRol(s.rol, "consulta") || puedeOperarGranja(s.rol))) return new Response("No autorizado", { status: 401 });

  const q = new URL(req.url).searchParams;
  const buscar = q.get("buscar") ?? "";
  const categoria = q.get("categoria") ?? "";
  const recinto = q.get("recinto") ?? "";
  const verCero = q.get("verCero") === "1";

  const [animales, raciones] = await Promise.all([
    prisma.animal.findMany({
      where: { activo: true },
      include: { categoria: { select: { nombre: true } }, recinto: { select: { nombre: true, ubicacion: true } } },
      orderBy: [{ categoria: { nombre: "asc" } }, { nombre: "asc" }],
    }),
    racionesConCalculo(),
  ]);

  // Costo de la dieta: lo de cada animal/grupo completo; lo de toda la categoría, por cabeza.
  const costoAnimal = new Map<string, number>();
  const costoCat = new Map<string, { costo: number; cabezas: number }>();
  const nRaciones = new Map<string, number>();
  for (const x of raciones) {
    if (x.r.animal_id) {
      costoAnimal.set(x.r.animal_id, (costoAnimal.get(x.r.animal_id) ?? 0) + x.costoMes);
      nRaciones.set(x.r.animal_id, (nRaciones.get(x.r.animal_id) ?? 0) + 1);
    } else if (x.r.categoria_animal_id) {
      const c = costoCat.get(x.r.categoria_animal_id) ?? { costo: 0, cabezas: x.cabezas };
      c.costo += x.costoMes;
      costoCat.set(x.r.categoria_animal_id, c);
    }
  }

  const palabras = sinTildes(buscar).split(/\s+/).filter(Boolean);
  const visibles = animales.filter((a) => {
    if (!verCero && a.cantidad === 0) return false;
    if (categoria && a.categoria_id !== categoria) return false;
    if (recinto && (recinto === "-" ? a.recinto_id !== null : a.recinto_id !== recinto)) return false;
    if (palabras.length === 0) return true;
    const texto = sinTildes([
      a.nombre, a.codigo, a.categoria.nombre, a.recinto?.nombre, a.recinto?.ubicacion, a.especie, a.raza, a.sexo, a.estado, a.observaciones, String(a.cantidad),
    ].filter(Boolean).join(" "));
    return palabras.every((p) => texto.includes(p));
  });

  const encabezado: CeldaExcel[] = [
    "Nombre", "Especie", "Raza", "Sexo", "Nacimiento", "Código", "Cabezas", "Categoría", "Recinto", "Ubicación",
    "Estado", "Raciones", "Alimento / día (COP)", "Alimento / mes (COP)", "Observaciones",
  ];
  const filas: CeldaExcel[][] = [encabezado];
  let tCab = 0, tDia = 0, tMes = 0;
  for (const a of visibles) {
    const cat = costoCat.get(a.categoria_id);
    const mes = Math.round((costoAnimal.get(a.id) ?? 0) + (cat && cat.cabezas > 0 ? (cat.costo * a.cantidad) / cat.cabezas : 0));
    const dia = Math.round(mes / 30);
    tCab += a.cantidad; tDia += dia; tMes += mes;
    filas.push([
      a.nombre, a.especie, a.raza, a.sexo === "desconocido" ? null : a.sexo.toUpperCase(),
      a.fecha_nacimiento ? fechaAMD(a.fecha_nacimiento) : null, a.codigo, a.cantidad, a.categoria.nombre,
      a.recinto?.nombre ?? "SIN UBICAR", a.recinto?.ubicacion ?? null, a.estado.toUpperCase(), nRaciones.get(a.id) ?? 0,
      dia, mes, a.observaciones,
    ]);
  }
  filas.push([]);
  filas.push(["TOTAL", null, null, null, null, null, tCab, `${visibles.length} registros`, null, null, null, null, tDia, tMes, null]);

  return respuestaXlsx([{ nombre: "Animales", filas }], `Inventario de animales ${fechaBogota()}`);
}
