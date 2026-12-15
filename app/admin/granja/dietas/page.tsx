import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { esConsumoLibre, franjasValidas } from "@/lib/animales/auto-alimentacion";
import { filtroVigencia, mananaBogota } from "@/lib/animales/vigencia";
import { decimalesColumna, esRecintoExterno, textoCelda, unidadInicialColumna, valorPorCabezaDia } from "@/lib/animales/dietas";
import DietasClient, { type ColumnaVista, type CeldaVista } from "./DietasClient";

export const dynamic = "force-dynamic";

/** Los turnos que más se repiten entre las raciones de una columna (vacío = los de la categoría). */
function turnosMasUsados(sets: string[][]): string[] {
  const cuenta = new Map<string, { n: number; set: string[] }>();
  for (const s of sets) {
    const k = s.join(",");
    cuenta.set(k, { n: (cuenta.get(k)?.n ?? 0) + 1, set: s });
  }
  return [...cuenta.values()].sort((a, b) => b.n - a.n)[0]?.set ?? [];
}

const orden = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });

// Cuadro de dietas: una fila por animal o grupo, una columna por alimento, y en cada celda la
// cantidad DIARIA por cabeza. Muestra la dieta tal como queda en la fecha "vigente desde"
// (por defecto, mañana), así lo ya programado aparece y no se duplica.
export default async function DietasPage({ searchParams }: { searchParams: Promise<{ categoria?: string; desde?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  // Ver: consulta o granja. Editar: supervisor (las dietas son un maestro, igual que crearRacion).
  const puedeEditar = tieneRol(s.rol, "supervisor");
  if (!puedeOperarGranja(s.rol) && !tieneRol(s.rol, "consulta")) return <main className="p-6">Sin acceso.</main>;

  const sp = await searchParams;
  const hoy = fechaBogota();
  const desde = sp.desde && /^\d{4}-\d{2}-\d{2}$/.test(sp.desde) && sp.desde >= hoy ? sp.desde : mananaBogota();

  const [categorias, alimentos] = await Promise.all([
    prisma.categoriaAnimal.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.alimento.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
  ]);
  const categoria =
    categorias.find((c) => c.id === sp.categoria) ??
    categorias.find((c) => c.nombre.trim().toUpperCase() === "EQUINOS") ??
    categorias[0];
  if (!categoria) return <main className="p-6">No hay categorías de animales.</main>;

  const animalesRaw = await prisma.animal.findMany({
    where: { activo: true, categoria_id: categoria.id, estado: { notIn: ["fallecido", "trasladado"] } },
    include: { recinto: { select: { nombre: true, tipo: true } } },
  });
  const animales = animalesRaw.filter((a) => !esRecintoExterno(a.recinto?.tipo)).sort((a, b) => orden(a.nombre, b.nombre));
  const externos = animalesRaw.length - animales.length;

  const [raciones, deCategoria] = await Promise.all([
    prisma.racion.findMany({
      where: { ...filtroVigencia(desde), tipo: "dieta", animal_id: { in: animales.map((a) => a.id) } },
      include: { alimento: true },
    }),
    prisma.racion.count({ where: { ...filtroVigencia(desde), tipo: "dieta", categoria_animal_id: categoria.id } }),
  ]);

  // Animales con al menos una ración > 0: los demás salen marcados "SIN DIETA".
  const conDieta = new Set(raciones.filter((r) => r.cantidad > 0 && r.animal_id).map((r) => r.animal_id!));
  // Dieta ya programada para después de la fecha que se ve: no es "sin dieta", es "dieta desde …".
  const futuras = await prisma.racion.findMany({
    where: { activo: true, tipo: "dieta", cantidad: { gt: 0 }, animal_id: { in: animales.map((a) => a.id) }, vigente_desde: { gt: new Date(`${desde}T23:59:59.999-05:00`) } },
    select: { animal_id: true, vigente_desde: true },
    orderBy: { vigente_desde: "asc" },
  });
  const dietaDesde = new Map<string, string>();
  for (const r of futuras) if (r.animal_id && r.vigente_desde && !dietaDesde.has(r.animal_id)) dietaDesde.set(r.animal_id, fechaBogota(r.vigente_desde));

  // Columnas: los alimentos con alguna ración de dieta vigente en la categoría.
  const alimentoDe = new Map(alimentos.map((a) => [a.id, a]));
  const porAlimento = new Map<string, typeof raciones>();
  for (const r of raciones) {
    if (!alimentoDe.has(r.alimento_id)) continue;
    const l = porAlimento.get(r.alimento_id) ?? [];
    l.push(r);
    porAlimento.set(r.alimento_id, l);
  }
  const columnas: ColumnaVista[] = [...porAlimento.entries()]
    .map(([id, rs]) => {
      const al = alimentoDe.get(id)!;
      return {
        alimento_id: id,
        nombre: al.nombre,
        unidad: unidadInicialColumna(al), // fija por la regla del negocio (g; paca para el heno)
        consumoLibre: rs.some((r) => esConsumoLibre(r.horario)),
        franjas: turnosMasUsados(rs.map((r) => franjasValidas(r.franjas))),
      };
    })
    .sort((a, b) => orden(a.nombre, b.nombre));
  const unidadDe = new Map(columnas.map((c) => [c.alimento_id, c.unidad]));

  // Celdas: la suma de las raciones del animal con ese alimento, por cabeza y por día.
  const celdas: Record<string, CeldaVista> = {};
  for (const r of raciones) {
    const al = alimentoDe.get(r.alimento_id);
    const animal = animales.find((a) => a.id === r.animal_id);
    const unidad = unidadDe.get(r.alimento_id);
    if (!al || !animal || !unidad) continue;
    const v = valorPorCabezaDia({ cantidad: r.cantidad, unidad: r.unidad, modo: r.modo, frecuencia: r.frecuencia }, animal.cantidad, al, unidad);
    const llave = `${animal.id}|${r.alimento_id}`;
    const previa = celdas[llave];
    const valor = (previa?.valor ?? 0) + (v ?? 0);
    celdas[llave] = {
      valor,
      texto: textoCelda(Math.round(valor * 1000) / 1000),
      raciones: (previa?.raciones ?? 0) + 1,
      grupal: (previa?.grupal ?? false) || (r.modo === "grupal" && animal.cantidad > 1),
    };
  }

  // Se redondea a los decimales de la unidad (g: 0; paca: 2): así lo que se ve es lo que se compara.
  for (const [llave, c] of Object.entries(celdas)) {
    const al = alimentoDe.get(llave.split("|")[1])!;
    const d = 10 ** decimalesColumna(al);
    c.valor = Math.round(c.valor * d) / d;
    c.texto = textoCelda(c.valor);
  }

  return (
    <DietasClient
      key={`${categoria.id}|${desde}`}
      puedeEditar={puedeEditar}
      hoy={hoy}
      desde={desde}
      categorias={categorias}
      categoriaId={categoria.id}
      filas={animales.map((a) => ({ id: a.id, nombre: a.nombre, cabezas: a.cantidad, recinto: a.recinto?.nombre ?? null, sinDieta: a.cantidad > 0 && !a.sin_dieta_bodega && deCategoria === 0 && !conDieta.has(a.id) && !dietaDesde.has(a.id), dietaDesde: conDieta.has(a.id) ? null : dietaDesde.get(a.id) ?? null }))}
      columnas={columnas}
      celdas={celdas}
      alimentos={alimentos.map((a) => {
        const al = { unidad_medida: a.unidad_medida, equivalencia_g: a.equivalencia_g, costo_unitario: a.costo_unitario, consumo_en_unidad_compra: a.consumo_en_unidad_compra };
        return { id: a.id, nombre: a.nombre, ...al, unidadInicial: unidadInicialColumna(al) };
      })}
      avisos={{ externos, deCategoria }}
    />
  );
}
