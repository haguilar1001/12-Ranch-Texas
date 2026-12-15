import { animalesSinDieta } from "@/lib/animales/sin-dieta";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { aBase, textoCompra, textoConsumo, textoPeso, unidadConsumo, costoCOP, type AlimentoUnidad } from "@/lib/animales/unidades";
import { consumoBaseDiario, costoDiario, costoMensual, describirRacion, sugerenciaDeEntrega } from "@/lib/animales/racion";
import { diasDeAutonomia } from "@/lib/animales/existencia";
import { inicioDelDiaOperativo, formatearFechaHoraCortaBogota, fechaBogota, fechaAMD } from "@/lib/tiempo";
import { textoTurnos } from "@/lib/animales/auto-alimentacion";
import { racionVigenteEn, diaComoFecha } from "@/lib/animales/vigencia";
import { etiquetaMotivoExtra } from "@/lib/animales/fuera-dieta";
import { resumirPorTipo, ETIQUETA_ANIMAL, type TipoMovAnimal } from "@/lib/inventario/kardex";
import { formatearNumero } from "@/lib/dinero/numero";
import AnimalesClient from "./AnimalesClient";

export const dynamic = "force-dynamic";

export default async function AnimalesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!puedeOperarGranja(s.rol)) return <main className="p-6">Sin acceso.</main>;

  const desdeHoy = inicioDelDiaOperativo();

  const inicioMes = new Date(`${fechaBogota().slice(0, 7)}-01T00:00:00-05:00`);

  const insumosCompra = prisma.insumoGranja.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, unidad: true } });
  const [animalesRaw, categoriasRaw, recintosRaw, alimentosRaw, racionesRaw, bitacoraRaw, empleadosRaw, comprasRaw, proveedoresRaw, novedadesRaw, novedadesMesRaw] = await Promise.all([
    prisma.animal.findMany({
      where: { activo: true },
      include: {
        categoria: { select: { id: true, nombre: true } },
        recinto: { select: { id: true, nombre: true, ubicacion: true } },
        traslados: { orderBy: { fecha: "desc" }, take: 5, include: { recinto_origen: { select: { nombre: true } }, recinto_destino: { select: { nombre: true } } } },
      },
      orderBy: [{ categoria: { nombre: "asc" } }, { nombre: "asc" }],
    }),
    prisma.categoriaAnimal.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.recinto.findMany({ orderBy: [{ activo: "desc" }, { nombre: "asc" }] }),
    prisma.alimento.findMany({ orderBy: [{ activo: "desc" }, { nombre: "asc" }] }),
    prisma.racion.findMany({
      // Las dietas cerradas por vigencia (las que reemplazó el cuadro de dietas) ya son historia.
      where: { OR: [{ vigente_hasta: null }, { vigente_hasta: { gte: diaComoFecha(fechaBogota()) } }] },
      include: {
        alimento: true,
        animal: { select: { id: true, nombre: true, cantidad: true, categoria_id: true } },
        categoria: { select: { id: true, nombre: true } },
      },
      orderBy: [{ activo: "desc" }, { id: "asc" }],
    }),
    prisma.registroAlimentacion.findMany({
      orderBy: { fecha: "desc" },
      take: 60,
      include: {
        alimento: true,
        animal: { select: { nombre: true } },
        categoria: { select: { nombre: true } },
        recinto: { select: { nombre: true } },
      },
    }),
    prisma.empleado.findMany({ where: { activo: true, vinculo: "fijo" }, select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
    prisma.compraAlimento.findMany({
      orderBy: [{ fecha_compra: "desc" }, { creado_en: "desc" }],
      take: 50,
      include: {
        proveedor: { select: { nombre: true } },
        gasto: { select: { estado: true } },
        detalle: { include: { alimento: true } },
      },
    }),
    prisma.proveedor.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
    prisma.movimientoAnimal.findMany({
      orderBy: [{ fecha: "desc" }, { creado_en: "desc" }],
      take: 200,
      include: { animal: { select: { nombre: true, categoria: { select: { nombre: true } } } }, fotos: { select: { id: true }, orderBy: { creado_en: "asc" } } },
    }),
    prisma.movimientoAnimal.findMany({
      where: { fecha: { gte: inicioMes }, tipo: { notIn: ["saldo_inicial", "traslado_entrada", "traslado_salida"] } },
      select: { tipo: true, cantidad: true, valor: true, anulado: true },
    }),
  ]);

  // Censo por categoría, para las raciones que se definen a nivel de categoría.
  const cabezasPorCategoria = new Map<string, number>();
  for (const a of animalesRaw) {
    cabezasPorCategoria.set(a.categoria_id, (cabezasPorCategoria.get(a.categoria_id) ?? 0) + a.cantidad);
  }

  const unidadDe = (a: { unidad_medida: string; equivalencia_g: number | null; costo_unitario: number | null; consumo_en_unidad_compra: boolean }): AlimentoUnidad => ({
    unidad_medida: a.unidad_medida,
    equivalencia_g: a.equivalencia_g,
    costo_unitario: a.costo_unitario,
    consumo_en_unidad_compra: a.consumo_en_unidad_compra,
  });

  // ---- Raciones con su cálculo (aquí vive la regla individual vs. grupal).
  const consumoDiarioPorAlimento = new Map<string, number>();
  const hoyDia = fechaBogota();
  const raciones = racionesRaw.map((r) => {
    // "Activa" = activa Y dentro de su vigencia hoy (una dieta programada para mañana aún no rige).
    const vigente = racionVigenteEn(r, hoyDia);
    const cabezas = r.animal ? r.animal.cantidad : cabezasPorCategoria.get(r.categoria_animal_id ?? "") ?? 0;
    const calc = { cantidad: r.cantidad, unidad: r.unidad, modo: r.modo, frecuencia: r.frecuencia };
    const al = unidadDe(r.alimento);
    const diario = consumoBaseDiario(calc, cabezas, al);
    if (vigente && diario) {
      consumoDiarioPorAlimento.set(r.alimento_id, (consumoDiarioPorAlimento.get(r.alimento_id) ?? 0) + diario);
    }
    return {
      id: r.id,
      destino: r.animal?.nombre ?? r.categoria?.nombre ?? "—",
      esGrupo: !!r.animal,
      destino_id: r.animal?.id ?? r.categoria?.id ?? "",
      alimento_id: r.alimento_id,
      alimento: r.alimento.nombre,
      cantidad: r.cantidad,
      unidad: r.unidad,
      modo: r.modo,
      frecuencia: r.frecuencia,
      horario: r.horario,
      observaciones: r.observaciones,
      activo: vigente,
      tipo: r.tipo,
      vigencia: r.tipo === "suplemento"
        ? [etiquetaMotivoExtra(r.motivo_extra), r.ordenado_por ? `ordenó ${r.ordenado_por}` : null, r.vigente_hasta ? `hasta ${fechaAMD(r.vigente_hasta)}` : null].filter(Boolean).join(" · ")
        : null,
      cabezas,
      resumen: [describirRacion(calc, al), textoTurnos(r.franjas)].filter(Boolean).join(" · "),
      franjas: r.franjas,
      turnosTexto: textoTurnos(r.franjas),
      diarioTexto: diario === null ? null : textoConsumo(diario, al),
      // Para editar: la cantidad en la unidad de consumo (g, o paca para el heno).
      cantidadConsumo: formatearNumero((aBase(r.cantidad, r.unidad, al) ?? r.cantidad) / unidadConsumo(al).base, { max: unidadConsumo(al).decimales }),
      unidadConsumo: unidadConsumo(al).unidad,
      sugerido: sugerenciaDeEntrega(calc, cabezas, al),
      costoDiario: costoDiario(calc, cabezas, al),
      costoMensual: costoMensual(calc, cabezas, al),
    };
  });

  // ---- Alimentos con existencia y autonomía.
  const alimentos = alimentosRaw.map((a) => {
    const al = unidadDe(a);
    const consumo = consumoDiarioPorAlimento.get(a.id) ?? 0;
    return {
      id: a.id,
      nombre: a.nombre,
      tipo: a.tipo,
      unidad_medida: a.unidad_medida,
      costo_unitario: a.costo_unitario,
      equivalencia_g: a.equivalencia_g,
      existencia_base: a.existencia_base,
      consumo_en_unidad_compra: a.consumo_en_unidad_compra,
      existenciaTexto: a.existencia_base === null ? null : textoCompra(a.existencia_base, al),
      existenciaPeso: a.existencia_base === null ? null : textoPeso(a.existencia_base, al),
      consumoDiarioPeso: consumo > 0 ? textoPeso(consumo, al) : null,
      valorExistencia: a.existencia_base === null ? null : costoCOP(a.existencia_base, al),
      consumoDiarioTexto: consumo > 0 ? textoCompra(consumo, al) : null,
      costoDiario: consumo > 0 ? costoCOP(consumo, al) : null,
      autonomiaDias: diasDeAutonomia(a.existencia_base, consumo),
      convertible: a.equivalencia_g !== null || ["kg", "g", "litro", "l", "ml", "unidad"].includes(a.unidad_medida.toLowerCase()),
      activo: a.activo,
    };
  });

  // ---- Recintos con su ocupación.
  const ocupacion = new Map<string, number>();
  for (const a of animalesRaw) {
    if (a.recinto_id) ocupacion.set(a.recinto_id, (ocupacion.get(a.recinto_id) ?? 0) + a.cantidad);
  }
  const recintos = recintosRaw.map((r) => ({
    id: r.id,
    nombre: r.nombre,
    tipo: r.tipo,
    ubicacion: r.ubicacion,
    capacidad: r.capacidad,
    descripcion: r.descripcion,
    activo: r.activo,
    ocupacion: ocupacion.get(r.id) ?? 0,
    grupos: animalesRaw.filter((a) => a.recinto_id === r.id).length,
  }));

  // ---- Animales.
  const animales = animalesRaw.map((a) => ({
    id: a.id,
    nombre: a.nombre,
    codigo: a.codigo,
    categoria_id: a.categoria_id,
    categoria: a.categoria.nombre,
    recinto_id: a.recinto_id,
    recinto: a.recinto?.nombre ?? null,
    ubicacion: a.recinto?.ubicacion ?? null,
    cantidad: a.cantidad,
    especie: a.especie,
    raza: a.raza,
    sexo: a.sexo,
    estado: a.estado,
    observaciones: a.observaciones,
    sinDietaBodega: a.sin_dieta_bodega,
    raciones: raciones.filter((r) => r.activo && ((r.esGrupo && r.destino_id === a.id) || (!r.esGrupo && r.destino_id === a.categoria_id))).length,
    historial: a.traslados.map((t) => ({
      fecha: formatearFechaHoraCortaBogota(t.fecha),
      origen: t.recinto_origen?.nombre ?? null,
      destino: t.recinto_destino.nombre,
      cantidad: t.cantidad,
      motivo: t.motivo,
    })),
  }));

  // ---- Bitácora.
  const bitacora = bitacoraRaw.map((b) => {
    const al = unidadDe(b.alimento);
    return {
      id: b.id,
      fecha: formatearFechaHoraCortaBogota(b.fecha),
      destino: b.animal?.nombre ?? b.categoria?.nombre ?? "—",
      recinto: b.recinto?.nombre ?? null,
      alimento: b.alimento.nombre,
      entregadaTexto: textoConsumo(b.cantidad_entregada, al),
      planeadaTexto: b.cantidad_planeada === null ? null : textoConsumo(b.cantidad_planeada, al),
      cumple: b.cantidad_planeada === null ? null : b.cantidad_entregada >= b.cantidad_planeada,
      costo: b.costo,
      estado: b.estado,
      motivo: b.motivo,
      observaciones: b.motivo_extra
        ? [`Fuera de dieta: ${etiquetaMotivoExtra(b.motivo_extra)}`, b.ordenado_por ? `ordenó ${b.ordenado_por}` : null, b.observaciones].filter(Boolean).join(" · ")
        : b.observaciones,
      anulado: b.anulado,
      motivo_anulacion: b.motivo_anulacion,
      automatico: b.automatico,
      franja: b.franja,
    };
  });

  // ---- Compras de alimento (la factura con su detalle).
  const compras = comprasRaw.map((c) => ({
    id: c.id,
    fecha: fechaBogota(c.fecha_compra),
    proveedor: c.proveedor?.nombre ?? "—",
    numero_factura: c.numero_factura,
    observaciones: c.observaciones,
    total: c.total,
    estado: c.estado,
    motivo_anulacion: c.motivo_anulacion,
    estadoGasto: c.gasto?.estado ?? null,
    lineas: c.detalle.map((d) => ({
      alimento: d.alimento.nombre,
      cantidadTexto: textoCompra(d.cantidad_base, unidadDe(d.alimento)),
      precio_unitario: d.precio_unitario,
      unidad: d.unidad,
      subtotal: d.subtotal,
    })),
  }));

  // ---- Novedades del censo (kardex de animales).
  const novedades = novedadesRaw.map((m) => ({
    id: m.id,
    fecha: formatearFechaHoraCortaBogota(m.fecha),
    grupo: m.animal.nombre,
    categoria: m.animal.categoria.nombre,
    tipo: m.tipo,
    etiqueta: ETIQUETA_ANIMAL[m.tipo as TipoMovAnimal] ?? m.tipo,
    cantidad: m.cantidad,
    motivo: m.motivo,
    valor: m.valor,
    tercero: m.tercero,
    anulado: m.anulado,
    motivo_anulacion: m.motivo_anulacion,
    anulable: !m.anulado && !(m.tipo === "saldo_inicial" && m.creado_por === "migracion"),
    fotos: m.fotos.map((f) => f.id),
  }));
  const resumenMes = resumirPorTipo(novedadesMesRaw).map((r) => ({ ...r, etiqueta: ETIQUETA_ANIMAL[r.tipo as TipoMovAnimal] ?? r.tipo }));

  const registrosHoy = bitacoraRaw.filter((b) => b.fecha >= desdeHoy && !b.anulado);
  const racionesDiariasActivas = racionesRaw.filter((r) => racionVigenteEn(r, hoyDia) && r.frecuencia === "diaria").length;

  const kpis = {
    cabezas: animalesRaw.reduce((t, a) => t + a.cantidad, 0),
    grupos: animalesRaw.length,
    sinUbicacion: animalesRaw.filter((a) => !a.recinto_id).length,
    recintos: recintosRaw.filter((r) => r.activo).length,
    costoDiario: raciones.filter((r) => r.activo).reduce((t, r) => t + (r.costoDiario ?? 0), 0),
    costoMensual: raciones.filter((r) => r.activo).reduce((t, r) => t + (r.costoMensual ?? 0), 0),
    entregasHoy: registrosHoy.length,
    costoHoy: registrosHoy.reduce((t, b) => t + (b.costo ?? 0), 0),
    racionesDiariasActivas,
  };

  return (
    <AnimalesClient
      sinDieta={await animalesSinDieta()}
      tabInicial={tab}
      esAdmin={tieneRol(s.rol, "administrador")}
      esSupervisor={tieneRol(s.rol, "supervisor")}
      kpis={kpis}
      animales={animales}
      categorias={categoriasRaw.map((c) => ({ id: c.id, nombre: c.nombre }))}
      recintos={recintos}
      alimentos={alimentos}
      raciones={raciones}
      bitacora={bitacora}
      empleados={empleadosRaw}
      compras={compras}
      proveedores={proveedoresRaw}
      insumos={await insumosCompra}
      hoy={fechaBogota()}
      novedades={novedades}
      resumenMes={resumenMes}
    />
  );
}
