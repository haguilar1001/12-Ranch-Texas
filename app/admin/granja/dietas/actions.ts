"use server";

// Cuadro de dietas: guarda en lote los cambios de las celdas. Por cada celda cambiada, la
// ración vieja se CIERRA (vigente_hasta = día anterior) y se crea una nueva con
// vigente_desde. Una celda vaciada solo cierra. Nunca se borra ni se sobrescribe una fila.
// Todo en una transacción y con auditoría.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { fechaBogota } from "@/lib/tiempo";
import { diaComoFecha, filtroVigencia } from "@/lib/animales/vigencia";
import { parseNumero, esRecintoExterno, planearCambioCelda, valorPorCabezaDia, type CambioCelda } from "@/lib/animales/dietas";
import { aBase, factorBase, unidadConsumo } from "@/lib/animales/unidades";
import { franjasValidas } from "@/lib/animales/auto-alimentacion";

interface Resultado { ok: boolean; error?: string; aviso?: string }

export interface CeldaCambiada {
  animal_id: string;
  alimento_id: string;
  /** Cantidad diaria por cabeza en la unidad de la columna; vacío = quitar. */
  valor: string;
  unidad: string;
  consumo_libre: boolean;
  /** Turnos de la columna: las raciones NUEVAS de esta celda los heredan. */
  franjas?: string[];
}

/** Cambiar solo los turnos de una columna (alimento) en TODAS sus raciones de dieta de la categoría. */
export interface TurnosColumna { alimento_id: string; franjas: string[] }

export async function guardarDietas(e: { categoria_id: string; desde: string; celdas: CeldaCambiada[]; turnos?: TurnosColumna[] }): Promise<Resultado> {
  const s = await obtenerSesion();
  // Cambiar una dieta es cambiar un maestro: igual que crearRacion, solo supervisor.
  if (!s || !tieneRol(s.rol, "supervisor")) return { ok: false, error: "Necesitas rol de supervisor para cambiar las dietas." };

  const hoy = fechaBogota();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.desde)) return { ok: false, error: "Indica desde qué fecha rige la dieta." };
  if (e.desde < hoy) return { ok: false, error: "La dieta nueva no puede regir desde un día pasado." };
  const turnos = e.turnos ?? [];
  if (e.celdas.length === 0 && turnos.length === 0) return { ok: false, error: "No hay cambios para guardar." };

  const animales = await prisma.animal.findMany({
    where: { activo: true, categoria_id: e.categoria_id, estado: { notIn: ["fallecido", "trasladado"] } },
    include: { recinto: { select: { tipo: true } } },
  });
  const permitidos = new Map(animales.filter((a) => !esRecintoExterno(a.recinto?.tipo)).map((a) => [a.id, a]));

  const alimentoIds = [...new Set([...e.celdas, ...turnos].map((c) => c.alimento_id))];
  const alimentos = new Map((await prisma.alimento.findMany({ where: { id: { in: alimentoIds }, activo: true } })).map((a) => [a.id, a]));

  const dueños = { tipo: "dieta" as const, animal_id: { in: [...permitidos.keys()] }, alimento_id: { in: alimentoIds } };
  const [existentes, futuras] = await Promise.all([
    prisma.racion.findMany({ where: { ...filtroVigencia(e.desde), ...dueños } }),
    // Programadas para entrar DESPUÉS de la fecha: al cambiar la celda también se cierran.
    prisma.racion.findMany({ where: { activo: true, ...dueños, vigente_desde: { gt: diaComoFecha(e.desde) } } }),
  ]);
  const porId = new Map([...existentes, ...futuras].map((r) => [r.id, r]));
  const aRex = (r: (typeof existentes)[number]) => ({
    id: r.id,
    vigente_desde: r.vigente_desde ? fechaBogota(r.vigente_desde) : null,
    horario: r.horario,
    observaciones: r.observaciones,
  });

  const cerrar: Array<{ id: string; vigente_hasta: string; observaciones?: string }> = [];
  const crear: Array<{ animal_id: string; alimento_id: string; franjas: string[]; nuevo: NonNullable<CambioCelda["crear"]> }> = [];

  for (const c of e.celdas) {
    const animal = permitidos.get(c.animal_id);
    const alimento = alimentos.get(c.alimento_id);
    if (alimento && factorBase(c.unidad, alimento) === null) {
      return { ok: false, error: `${alimento.nombre}: la unidad "${c.unidad}" no se puede convertir (falta declarar cuántos gramos trae un ${alimento.unidad_medida}).` };
    }
    if (alimento && c.valor.trim() !== "") {
      const n = parseNumero(c.valor);
      if (n === null || n < 0) return { ok: false, error: `${animal?.nombre ?? ""} · ${alimento.nombre}: "${c.valor}" no es una cantidad válida.` };
      if (n > 0 && (aBase(n, c.unidad, alimento) ?? 0) <= 0) return { ok: false, error: `${alimento.nombre}: ${c.valor} ${c.unidad} es menos de 1 g; escriba una cantidad mayor.` };
    }
    // La unidad de la columna la fija la regla del negocio (g, o paca para el heno): no se elige.
    if (alimento && c.unidad !== unidadConsumo(alimento).unidad) {
      return { ok: false, error: `${alimento.nombre}: se captura en ${unidadConsumo(alimento).unidad}, no en "${c.unidad}".` };
    }
    if (!animal) return { ok: false, error: "Una de las filas ya no está en este cuadro. Recarga la página." };
    if (!alimento) return { ok: false, error: "Uno de los alimentos ya no está activo. Recarga la página." };

    const delasCelda = existentes.filter((r) => r.animal_id === c.animal_id && r.alimento_id === c.alimento_id);
    const valorActual = delasCelda.length === 0
      ? null
      : delasCelda.reduce<number | null>((t, r) => {
          const v = valorPorCabezaDia({ cantidad: r.cantidad, unidad: r.unidad, modo: r.modo, frecuencia: r.frecuencia }, animal.cantidad, alimento, c.unidad);
          return t === null || v === null ? null : t + v;
        }, 0);

    const plan = planearCambioCelda({
      existentes: delasCelda.map(aRex),
      futuras: futuras.filter((r) => r.animal_id === c.animal_id && r.alimento_id === c.alimento_id).map(aRex),
      valorActual,
      valorNuevo: c.valor,
      unidadColumna: c.unidad,
      consumoLibre: c.consumo_libre,
      alimento,
      desde: e.desde,
    });
    if (plan === null) continue;
    if ("error" in plan) return { ok: false, error: `${animal.nombre} · ${alimento.nombre}: ${plan.error}` };
    cerrar.push(...plan.cerrar);
    if (plan.crear) crear.push({ animal_id: c.animal_id, alimento_id: c.alimento_id, franjas: franjasValidas(c.franjas), nuevo: plan.crear });
  }

  // Solo turnos: se actualizan en el lugar (no cambia la cantidad, no necesita vigencia).
  const paraTurnos = turnos.length === 0 ? [] : await prisma.racion.findMany({
    where: {
      activo: true, tipo: "dieta", animal_id: { in: [...permitidos.keys()] }, alimento_id: { in: turnos.map((t) => t.alimento_id) },
      OR: [{ vigente_hasta: null }, { vigente_hasta: { gte: diaComoFecha(hoy) } }],
    },
    select: { id: true, alimento_id: true, franjas: true },
  });
  for (const t of turnos) if (!alimentos.has(t.alimento_id)) return { ok: false, error: "Uno de los alimentos ya no está activo. Recarga la página." };
  const turnosDe = new Map(turnos.map((t) => [t.alimento_id, franjasValidas(t.franjas)]));
  const cambiosTurnos = paraTurnos.filter((r) => (turnosDe.get(r.alimento_id) ?? []).join() !== r.franjas.join());

  if (cerrar.length === 0 && crear.length === 0 && cambiosTurnos.length === 0) return { ok: false, error: "No hay cambios para guardar." };

  await prisma.$transaction(async (tx) => {
    for (const r of cambiosTurnos) {
      await tx.racion.update({ where: { id: r.id }, data: { franjas: turnosDe.get(r.alimento_id)!, actualizado_por: s.id } });
    }
    for (const x of cerrar) {
      await tx.racion.update({
        where: { id: x.id },
        // Nunca se apaga con `activo`: la cierra `vigente_hasta`, y la planilla de días anteriores la sigue viendo.
        data: { vigente_hasta: diaComoFecha(x.vigente_hasta), ...(x.observaciones ? { observaciones: x.observaciones } : {}), actualizado_por: s.id },
      });
    }
    for (const x of crear) {
      await tx.racion.create({
        data: {
          animal_id: x.animal_id,
          alimento_id: x.alimento_id,
          cantidad: x.nuevo.cantidad,
          unidad: x.nuevo.unidad,
          modo: "individual", // la celda es por cabeza
          frecuencia: "diaria",
          horario: x.nuevo.horario,
          observaciones: x.nuevo.observaciones,
          tipo: "dieta",
          franjas: x.franjas,
          vigente_desde: diaComoFecha(e.desde),
          creado_por: s.id,
        },
      });
    }
  }, { timeout: 120000 });

  await registrarAuditoria({
    usuario_id: s.id, entidad: "racion", entidad_id: `dietas ${e.categoria_id}`, accion: "cuadro_dietas",
    datos_antes: {
      turnos: cambiosTurnos.map((r) => ({ id: r.id, alimento_id: r.alimento_id, franjas: r.franjas })),
      cerradas: cerrar.map((x) => {
        const r = porId.get(x.id)!;
        return { id: x.id, animal_id: r.animal_id, alimento_id: r.alimento_id, cantidad: r.cantidad, unidad: r.unidad, modo: r.modo, frecuencia: r.frecuencia, vigente_hasta_nuevo: x.vigente_hasta };
      }),
    },
    datos_despues: {
      desde: e.desde,
      turnos: cambiosTurnos.map((r) => ({ id: r.id, alimento_id: r.alimento_id, franjas: turnosDe.get(r.alimento_id) })),
      creadas: crear.map((x) => ({ animal_id: x.animal_id, alimento_id: x.alimento_id, franjas: x.franjas, cantidad: x.nuevo.cantidad, unidad: x.nuevo.unidad })),
    },
  });
  revalidatePath("/admin/granja/dietas");
  revalidatePath("/admin/animales");
  return { ok: true, aviso: `${crear.length} ración(es) nuevas desde ${e.desde}; ${cerrar.length} cerrada(s)${cambiosTurnos.length ? `; turnos cambiados en ${cambiosTurnos.length} ración(es)` : ""}.` };
}
