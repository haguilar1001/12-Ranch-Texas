import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { fechaAMD, fechaBogota } from "@/lib/tiempo";
import { rangoDe } from "@/app/admin/reportes/periodo";
import { kardexAlimento, type LineaKardex, type MovKardex } from "@/lib/animales/kardex";
import { EFECTO_INSUMO, ETIQUETA_CATEGORIA, ETIQUETA_MOV_INSUMO, type TipoMovInsumo } from "@/lib/granja/insumos";
import KardexVista from "@/components/kardex/KardexVista";

export const dynamic = "force-dynamic";

// Kardex de insumos de la granja (aseo, desinfección, venenos, medicamentos): igual que el de
// alimentos. Los movimientos anulados no cuentan (tampoco cuentan para la existencia).
const CORTA: Partial<Record<TipoMovInsumo, string>> = { entrada_otra: "Otra entrada", consumo: "Consumo", perdida: "Pérdida", vencido: "Vencido", ajuste: "Conteo físico" };

export default async function KardexInsumosPage({ searchParams }: { searchParams: Promise<{ anio?: string; mes?: string; fecha?: string; item?: string; todos?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!puedeOperarGranja(s.rol) && !tieneRol(s.rol, "consulta")) return <main className="p-6">Sin acceso.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const periodo = rangoDe({ fecha: sp.fecha, anio: sp.anio, mes: sp.mes }, hoy);

  const [insumos, movs, usuarios] = await Promise.all([
    prisma.insumoGranja.findMany({ where: { activo: true }, orderBy: [{ categoria: "asc" }, { nombre: "asc" }], select: { id: true, nombre: true, unidad: true, categoria: true } }),
    prisma.movimientoInsumo.findMany({
      where: { anulado: false, fecha: { lt: periodo.fin } },
      select: {
        insumo_id: true, tipo: true, cantidad: true, fecha: true, creado_en: true, creado_por: true, motivo: true, lote: true, vencimiento: true,
        proveedor: { select: { nombre: true } },
        fumigacion: { select: { zona: true, recinto: { select: { nombre: true } } } },
        tratamiento: { select: { animal: { select: { nombre: true } } } },
      },
    }),
    prisma.usuario.findMany({ select: { id: true, nombre: true } }),
  ]);
  const nombreDe = new Map(usuarios.map((u) => [u.id, u.nombre]));

  // Etiqueta del tipo en `motivo` (para la columna Movimiento) y lo demás en `detalle`.
  const porInsumo = new Map<string, MovKardex[]>();
  for (const m of movs) {
    const tipo = m.tipo as TipoMovInsumo;
    const detalle = [
      m.fumigacion ? `fumigación en ${m.fumigacion.recinto?.nombre ?? m.fumigacion.zona ?? "—"}` : null,
      m.tratamiento ? `tratamiento de ${m.tratamiento.animal.nombre}` : null,
      m.proveedor?.nombre ?? null,
      m.lote ? `lote ${m.lote}` : null,
      m.vencimiento ? `vence ${fechaAMD(fechaBogota(m.vencimiento))}` : null,
      m.motivo,
    ].filter(Boolean).join(" · ");
    const l = porInsumo.get(m.insumo_id) ?? [];
    l.push({
      tipo: EFECTO_INSUMO[tipo], cantidad_base: Number(m.cantidad), fecha: m.fecha, creado_en: m.creado_en, dia: fechaBogota(m.fecha),
      motivo: CORTA[tipo] ?? ETIQUETA_MOV_INSUMO[tipo], detalle: detalle || null,
      quien: m.creado_por ? nombreDe.get(m.creado_por) ?? null : null,
    });
    porInsumo.set(m.insumo_id, l);
  }
  const items = insumos
    .map((i) => ({
      id: i.id, nombre: i.nombre, unidad: i.unidad, sub: ETIQUETA_CATEGORIA[i.categoria], factor: null,
      k: kardexAlimento(porInsumo.get(i.id) ?? [], periodo.inicio, periodo.fin),
    }))
    .filter((x) => Math.abs(x.k.inicial) > 1e-9 || x.k.lineas.length || Math.abs(x.k.final) > 1e-9);

  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams(periodo.fecha ? { fecha: periodo.fecha } : { anio: String(periodo.anio), mes: String(periodo.mes) });
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `?${p.toString()}`;
  };

  return (
    <KardexVista
      titulo="Kardex de insumos"
      singular="insumo"
      descripcion={<>
        Aseo, desinfección, venenos de fumigación y medicamentos. Existencia inicial + entradas − salidas ± ajuste por conteo = existencia final.
        Las <b>entradas</b> son compras, saldos iniciales y otras entradas; las <b>salidas</b>, consumos, fumigaciones, tratamientos, pérdidas y vencidos;
        el <b>ajuste</b>, la diferencia entre el conteo físico y lo que decía el sistema. Debajo, el detalle de cada insumo con cada movimiento.
      </>}
      periodo={periodo}
      hoy={hoy}
      todos={sp.todos === "1"}
      sel={sp.item ?? null}
      qs={qs}
      items={items}
      decResumen={3}
      decDetalle={3}
      soloDia
      movimiento={(l: LineaKardex) => l.concepto}
      detalle={(l: LineaKardex) => l.detalle ?? ""}
    />
  );
}
