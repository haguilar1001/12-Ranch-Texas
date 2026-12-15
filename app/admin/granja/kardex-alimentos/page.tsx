import { INICIO_KARDEX_ALIMENTOS } from "@/lib/animales/existencia";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { rangoDe } from "@/app/admin/reportes/periodo";
import { baseporUnidadCompra } from "@/lib/animales/unidades";
import { kardexAlimento, type LineaKardex } from "@/lib/animales/kardex";
import KardexVista from "@/components/kardex/KardexVista";

export const dynamic = "force-dynamic";

// Kardex de alimentos: arriba el resumen (existencia inicial, entradas, salidas, ajuste por
// conteo y existencia final del período) y debajo, alimento por alimento, CADA movimiento con
// su fecha y hora, a qué animal o grupo fue, quién lo registró y el saldo después.
export default async function KardexAlimentosPage({ searchParams }: { searchParams: Promise<{ anio?: string; mes?: string; fecha?: string; item?: string; todos?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!puedeOperarGranja(s.rol) && !tieneRol(s.rol, "consulta")) return <main className="p-6">Sin acceso.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const periodo = rangoDe({ fecha: sp.fecha, anio: sp.anio, mes: sp.mes }, hoy);
  const todos = sp.todos === "1";
  // El kardex arranca el 15/12/2026 (saldo inicial por conteo físico): lo anterior no cuenta.
  const inicio = new Date(Math.max(periodo.inicio.getTime(), INICIO_KARDEX_ALIMENTOS.getTime()));
  const fin = new Date(Math.max(periodo.fin.getTime(), inicio.getTime()));

  const [alimentos, previos, delPeriodo, usuarios] = await Promise.all([
    prisma.alimento.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, unidad_medida: true, equivalencia_g: true, costo_unitario: true } }),
    // Antes del período solo hace falta para la existencia inicial.
    prisma.movimientoAlimento.findMany({
      where: { fecha: { gte: INICIO_KARDEX_ALIMENTOS, lt: inicio } },
      select: { alimento_id: true, tipo: true, cantidad_base: true, fecha: true, creado_en: true },
    }),
    prisma.movimientoAlimento.findMany({
      where: { fecha: { gte: inicio, lt: fin } },
      select: {
        alimento_id: true, tipo: true, cantidad_base: true, fecha: true, creado_en: true, motivo: true, alimentacion_id: true, creado_por: true,
        alimentacion: { select: { automatico: true, franja: true, animal: { select: { nombre: true } }, categoria: { select: { nombre: true } }, recinto: { select: { nombre: true } } } },
        compra: { select: { numero_factura: true, proveedor: { select: { nombre: true } } } },
      },
    }),
    prisma.usuario.findMany({ select: { id: true, nombre: true } }),
  ]);
  const nombreDe = new Map(usuarios.map((u) => [u.id, u.nombre]));

  type Mov = Parameters<typeof kardexAlimento>[0][number];
  const porAlimento = new Map<string, Mov[]>();
  const agregar = (id: string, m: Mov) => {
    const l = porAlimento.get(id) ?? [];
    l.push(m);
    porAlimento.set(id, l);
  };
  for (const m of previos) agregar(m.alimento_id, { ...m, dia: fechaBogota(m.fecha) });
  for (const m of delPeriodo) {
    const a = m.alimentacion;
    const detalle = a
      ? [a.animal?.nombre ?? a.categoria?.nombre, a.recinto?.nombre, a.franja ? `ración de ${a.franja}` : null].filter(Boolean).join(" · ")
      : m.compra
        ? [m.compra.numero_factura ? `FACTURA ${m.compra.numero_factura}` : null, m.compra.proveedor?.nombre].filter(Boolean).join(" · ") || m.motivo
        : m.motivo;
    agregar(m.alimento_id, {
      tipo: m.tipo, cantidad_base: m.cantidad_base, fecha: m.fecha, creado_en: m.creado_en, consumo: m.alimentacion_id !== null,
      motivo: m.compra ? "Compra" : m.motivo, dia: fechaBogota(m.fecha), detalle: detalle || null,
      quien: a?.automatico ? "Automático" : (m.creado_por ? nombreDe.get(m.creado_por) ?? null : null),
    });
  }
  const filas = alimentos.map((a) => ({ a, k: kardexAlimento(porAlimento.get(a.id) ?? [], inicio, fin) }))
    .filter((f) => f.k.inicial || f.k.lineas.length || f.k.final);
  const sel = sp.item ?? null;

  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams(periodo.fecha ? { fecha: periodo.fecha } : { anio: String(periodo.anio), mes: String(periodo.mes) });
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `?${p.toString()}`;
  };
  const movimiento = (l: LineaKardex) =>
    l.tipo === "ajuste" ? ((l.detalle ?? l.concepto ?? "").startsWith("Saldo inicial") ? "Saldo inicial" : "Conteo físico") : l.concepto === "Consumo de los animales" ? "Consumo" : l.concepto === "Compra" ? "Compra" : l.tipo === "entrada" ? "Entrada" : "Salida";
  const detalle = (l: LineaKardex) => l.detalle ?? (["Conteo físico", "Entrada", "Salida", "Compra", "Consumo de los animales"].includes(l.concepto) ? "" : l.concepto);

  return (
    <KardexVista
      titulo="Kardex de alimentos"
      singular="alimento"
      descripcion={<>
        Existencia inicial + entradas − salidas ± ajuste por conteo = existencia final. Las <b>entradas</b> son las compras recibidas;
        las <b>salidas</b>, lo que comieron los animales (bitácora) y las mermas; el <b>ajuste</b> es la diferencia entre el conteo físico y lo que decía el sistema.
        Debajo, el detalle de cada alimento con cada movimiento. El kardex arranca el <b>15/12/2026</b> con el conteo físico como saldo inicial.
      </>}
      periodo={periodo}
      hoy={hoy}
      todos={todos}
      sel={sel}
      qs={qs}
      // En la unidad de compra (bultos, pacas…), con los kg debajo: una ración suele ser una fracción pequeña.
      items={filas.map(({ a, k }) => ({ id: a.id, nombre: a.nombre, unidad: a.unidad_medida, k, factor: baseporUnidadCompra(a), conKg: baseporUnidadCompra(a) !== null && baseporUnidadCompra(a) !== 1000 }))}
      decResumen={2}
      movimiento={movimiento}
      detalle={detalle}
      pie={<>
        Una compra cuenta desde la fecha con que se registra. Si el alimento llega antes que la factura, regístrala con la fecha en que llegó;
        si no, los días entre la llegada y la factura el sistema muestra menos de lo que hay.
      </>}
    />
  );
}
