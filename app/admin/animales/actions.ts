"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { aBase, costoCOP, textoCompra, unidadBase, unidadConsumo, type AlimentoUnidad } from "@/lib/animales/unidades";
import { cantidadPorEntrega, consumoBaseDiario, type FrecuenciaRacion, type ModoRacion } from "@/lib/animales/racion";
import { recalcularExistencia, registrarEntregaConKardex } from "@/lib/animales/alimentacion";
import { calcularLineasCompra, preciosQueCambian } from "@/lib/animales/compras";
import type { Tx } from "@/lib/db";
import { fechaBogota, fechaAMD } from "@/lib/tiempo";
import { filtroVigencia, diaComoFecha, racionVigenteEn, suplementoAplicaEnTurno } from "@/lib/animales/vigencia";
import { parseNumero } from "@/lib/animales/dietas";
import { claveBloque, estadoDeBloque, repartirProporcional, vaEnBloque } from "@/lib/animales/bloques";
import { esMotivoExtra, errorFechaFinSuplemento, errorFechaRegistro, diasEntre, etiquetaMotivoExtra } from "@/lib/animales/fuera-dieta";
import { sumarDias } from "@/lib/animales/vigencia";
import { TODAS_LAS_FRANJAS, esConsumoLibre, franjasValidas, type Franja } from "@/lib/animales/auto-alimentacion";
import {
  ETIQUETA_FRANJA, aValorPlanilla, claveRegistro, fechaDelTurno, estadoDeEntrega, resolverReal, teoricoEnFranja, textoPlanilla, unidadPlanilla,
  type RacionPlanilla,
} from "@/lib/animales/planilla";
import { fechaDelHecho, NOVEDADES_ANIMAL, MOTIVO_OBLIGATORIO_ANIMAL, type TipoMovAnimal } from "@/lib/inventario/kardex";
import { recalcularCenso, SaldoNegativoError } from "@/lib/inventario/recalcular";
import type { Prisma } from "@prisma/client";
import { aprenderEquivalenciasTx, urlArchivo } from "@/lib/facturas/leer-bd";
import { recalcularInsumo } from "@/lib/granja/insumos-bd";
import { limpiarNit } from "@/lib/facturas/factura";
import { leerFotosForm } from "@/lib/fotos/leer";

interface Resultado {
  ok: boolean;
  error?: string;
  aviso?: string;
  id?: string;
}

const RUTA = "/admin/animales";

/** Maestros: recintos, alimentos y dieta. Decisiones de parámetro. */
async function supervisor() {
  const s = await obtenerSesion();
  return s && tieneRol(s.rol, "supervisor") ? s : null;
}

/** Operación diaria: alimentar, trasladar, mover inventario de alimento. */
async function granja() {
  const s = await obtenerSesion();
  return s && puedeOperarGranja(s.rol) ? s : null;
}

const SIN_PERMISO_GRANJA = "Tu rol no puede operar el módulo de Animales.";

async function admin() {
  const s = await obtenerSesion();
  return s && tieneRol(s.rol, "administrador") ? s : null;
}

/** Acepta "0,8", "0.8", "1.500" (miles) y devuelve el número. null si no es válido. */
function parseCantidad(texto: string | number): number | null {
  return parseNumero(texto);
}

function entero(v: string | number | null | undefined): number | null | "error" {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseInt(String(v).replace(/[^\d-]/g, ""), 10);
  if (!Number.isInteger(n)) return "error";
  return n;
}

const texto = (v: string | null | undefined): string | null => {
  const t = v?.trim();
  return t ? t : null;
};

// ============================================================ RECINTOS (ubicación)

interface EntradaRecinto {
  nombre: string;
  tipo?: string | null;
  ubicacion?: string | null;
  capacidad?: string | number | null;
  descripcion?: string | null;
}

export async function crearRecinto(e: EntradaRecinto): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "Necesitas rol de supervisor." };

  const nombre = e.nombre?.trim();
  if (!nombre) return { ok: false, error: "El nombre del recinto es obligatorio." };

  const repetido = await prisma.recinto.findFirst({ where: { nombre } });
  if (repetido) return { ok: false, error: `Ya existe un recinto llamado "${nombre}".` };

  const cap = entero(e.capacidad);
  if (cap === "error" || (cap !== null && cap < 0)) return { ok: false, error: "La capacidad debe ser un entero mayor o igual a 0." };

  const r = await prisma.recinto.create({
    data: {
      nombre,
      tipo: texto(e.tipo),
      ubicacion: texto(e.ubicacion),
      capacidad: cap,
      descripcion: texto(e.descripcion),
      creado_por: s.id,
    },
  });

  await registrarAuditoria({ usuario_id: s.id, entidad: "recinto", entidad_id: r.id, accion: "crear", datos_despues: { nombre } });
  revalidatePath(RUTA);
  return { ok: true };
}

export async function editarRecinto(id: string, cambios: EntradaRecinto): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "Necesitas rol de supervisor." };

  const antes = await prisma.recinto.findUnique({ where: { id } });
  if (!antes) return { ok: false, error: "Recinto no encontrado." };

  const nombre = cambios.nombre?.trim();
  if (!nombre) return { ok: false, error: "El nombre no puede quedar vacío." };

  const cap = entero(cambios.capacidad);
  if (cap === "error" || (cap !== null && cap < 0)) return { ok: false, error: "La capacidad debe ser un entero mayor o igual a 0." };

  await prisma.recinto.update({
    where: { id },
    data: {
      nombre,
      tipo: texto(cambios.tipo),
      ubicacion: texto(cambios.ubicacion),
      capacidad: cap,
      descripcion: texto(cambios.descripcion),
      actualizado_por: s.id,
    },
  });

  await registrarAuditoria({
    usuario_id: s.id, entidad: "recinto", entidad_id: id, accion: "editar",
    datos_antes: { nombre: antes.nombre, tipo: antes.tipo, ubicacion: antes.ubicacion, capacidad: antes.capacidad },
    datos_despues: { nombre, tipo: texto(cambios.tipo), ubicacion: texto(cambios.ubicacion), capacidad: cap },
  });
  revalidatePath(RUTA);
  return { ok: true };
}

/** Baja lógica. No se permite si todavía hay animales adentro. */
export async function cambiarEstadoRecinto(id: string, activo: boolean): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "Necesitas rol de supervisor." };

  if (!activo) {
    const dentro = await prisma.animal.count({ where: { recinto_id: id, activo: true } });
    if (dentro > 0) return { ok: false, error: `No puedes desactivar el recinto: todavía hay ${dentro} grupo(s) adentro. Trasládalos primero.` };
  }

  await prisma.recinto.update({ where: { id }, data: { activo, actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "recinto", entidad_id: id, accion: activo ? "activar" : "desactivar" });
  revalidatePath(RUTA);
  return { ok: true };
}

// ============================================================ ANIMALES (inventario + ubicación)

interface EntradaAnimal {
  nombre: string;
  categoria_id: string;
  recinto_id?: string | null;
  cantidad?: string | number;
  /** Cómo llegan las cabezas del grupo nuevo: saldo inicial, compra, nacimiento o donación. */
  origen?: string;
  codigo?: string | null;
  especie?: string | null;
  raza?: string | null;
  sexo?: string;
  observaciones?: string | null;
  /** No come de la bodega: no sale en la alerta "sin dieta". */
  sin_dieta_bodega?: boolean;
}

const SEXOS = ["macho", "hembra", "desconocido"] as const;
const ESTADOS_ANIMAL = ["activo", "enfermo", "cuarentena", "fallecido", "trasladado"] as const;
const ORIGENES_GRUPO: TipoMovAnimal[] = ["saldo_inicial", "compra", "nacimiento", "donacion_recibida"];

export async function crearAnimal(e: EntradaAnimal): Promise<Resultado> {
  const s = await granja();
  if (!s) return { ok: false, error: SIN_PERMISO_GRANJA };

  const nombre = e.nombre?.trim();
  if (!nombre) return { ok: false, error: "El nombre del grupo o animal es obligatorio." };
  if (!e.categoria_id) return { ok: false, error: "Elige la categoría." };

  const cantidad = entero(e.cantidad ?? 1);
  if (cantidad === "error" || cantidad === null || cantidad < 0) return { ok: false, error: "La cantidad de cabezas debe ser un entero mayor o igual a 0." };

  const origen = ORIGENES_GRUPO.includes(e.origen as TipoMovAnimal) ? (e.origen as TipoMovAnimal) : "saldo_inicial";
  const sexo = SEXOS.includes(e.sexo as (typeof SEXOS)[number]) ? (e.sexo as (typeof SEXOS)[number]) : "desconocido";
  const recinto_id = texto(e.recinto_id);

  const aviso = recinto_id ? await avisoDeCapacidad(recinto_id, cantidad) : undefined;

  const a = await prisma.$transaction(async (tx) => {
    const creado = await tx.animal.create({
      data: {
        nombre,
        categoria_id: e.categoria_id,
        recinto_id,
        cantidad: 0,
        codigo: texto(e.codigo),
        especie: texto(e.especie),
        raza: texto(e.raza),
        sexo,
        observaciones: texto(e.observaciones),
        creado_por: s.id,
      },
    });
    // Las cabezas entran por el kardex, nunca escritas a mano.
    if (cantidad > 0) {
      await tx.movimientoAnimal.create({
        data: { animal_id: creado.id, tipo: origen, cantidad, fecha: new Date(), motivo: "Grupo creado", creado_por: s.id },
      });
      await recalcularCenso(tx, creado.id, s.id, nombre);
    }
    // La primera ubicación también queda en el historial.
    if (recinto_id) {
      await tx.trasladoAnimal.create({
        data: { animal_id: creado.id, recinto_destino_id: recinto_id, cantidad, motivo: "Ubicación inicial", creado_por: s.id },
      });
    }
    return creado;
  });

  await registrarAuditoria({ usuario_id: s.id, entidad: "animal", entidad_id: a.id, accion: "crear", datos_despues: { nombre, cantidad, origen, recinto_id } });
  revalidatePath(RUTA);
  return { ok: true, aviso };
}

export async function editarAnimal(id: string, cambios: Partial<EntradaAnimal> & { estado?: string }): Promise<Resultado> {
  const s = await granja();
  if (!s) return { ok: false, error: SIN_PERMISO_GRANJA };

  const antes = await prisma.animal.findUnique({ where: { id } });
  if (!antes) return { ok: false, error: "Grupo no encontrado." };

  if (cambios.cantidad !== undefined && entero(cambios.cantidad) !== antes.cantidad) {
    return { ok: false, error: "Las cabezas ya no se editan a mano: registra la novedad (nacimiento, muerte, venta, ajuste por conteo…)." };
  }

  const data: Prisma.AnimalUpdateInput = { actualizado_por: s.id };

  if (cambios.nombre !== undefined) {
    if (!cambios.nombre.trim()) return { ok: false, error: "El nombre no puede quedar vacío." };
    data.nombre = cambios.nombre.trim();
  }
  if (cambios.categoria_id) data.categoria = { connect: { id: cambios.categoria_id } };
  if (cambios.codigo !== undefined) data.codigo = texto(cambios.codigo);
  if (cambios.especie !== undefined) data.especie = texto(cambios.especie);
  if (cambios.raza !== undefined) data.raza = texto(cambios.raza);
  if (cambios.observaciones !== undefined) data.observaciones = texto(cambios.observaciones);
  if (cambios.sin_dieta_bodega !== undefined) data.sin_dieta_bodega = !!cambios.sin_dieta_bodega;
  if (cambios.sexo !== undefined && SEXOS.includes(cambios.sexo as (typeof SEXOS)[number])) {
    data.sexo = cambios.sexo as (typeof SEXOS)[number];
  }
  if (cambios.estado !== undefined) {
    if (!ESTADOS_ANIMAL.includes(cambios.estado as (typeof ESTADOS_ANIMAL)[number])) return { ok: false, error: "Estado no válido." };
    data.estado = cambios.estado as (typeof ESTADOS_ANIMAL)[number];
  }

  await prisma.animal.update({ where: { id }, data });
  const { cantidad: _ignorada, ...sinCantidad } = cambios;
  void _ignorada;
  await registrarAuditoria({
    usuario_id: s.id, entidad: "animal", entidad_id: id, accion: "editar",
    datos_antes: { nombre: antes.nombre, estado: antes.estado },
    datos_despues: JSON.parse(JSON.stringify(sinCantidad)),
  });
  revalidatePath(RUTA);
  return { ok: true };
}

/** Aviso (no bloqueo) si el recinto se pasa de su capacidad declarada. */
async function avisoDeCapacidad(recintoId: string, entran: number, excluirAnimalId?: string): Promise<string | undefined> {
  const recinto = await prisma.recinto.findUnique({ where: { id: recintoId } });
  if (!recinto?.capacidad) return undefined;
  const dentro = await prisma.animal.aggregate({
    where: { recinto_id: recintoId, activo: true, ...(excluirAnimalId ? { id: { not: excluirAnimalId } } : {}) },
    _sum: { cantidad: true },
  });
  const total = (dentro._sum.cantidad ?? 0) + entran;
  if (total > recinto.capacidad) {
    return `Ojo: ${recinto.nombre} quedaría con ${total} cabezas y su capacidad es ${recinto.capacidad}.`;
  }
  return undefined;
}

/**
 * Mueve un grupo a otro recinto y deja el movimiento en el historial.
 * Traslado PARCIAL (menos cabezas que el grupo): las cabezas pasan a un grupo del mismo nombre y
 * categoría en el recinto destino (si no existe, se crea). El censo total del parque no cambia:
 * queda un traslado_salida en el origen y un traslado_entrada en el destino, enlazados.
 */
export async function trasladarAnimal(
  animalId: string,
  recintoDestinoId: string,
  opciones: { cantidad?: string | number; motivo?: string } = {},
): Promise<Resultado> {
  const s = await granja();
  if (!s) return { ok: false, error: SIN_PERMISO_GRANJA };

  const animal = await prisma.animal.findUnique({ where: { id: animalId } });
  if (!animal) return { ok: false, error: "Grupo no encontrado." };
  if (!recintoDestinoId) return { ok: false, error: "Elige el recinto de destino." };
  if (animal.recinto_id === recintoDestinoId) return { ok: false, error: "El grupo ya está en ese recinto." };

  const destino = await prisma.recinto.findUnique({ where: { id: recintoDestinoId } });
  if (!destino || !destino.activo) return { ok: false, error: "El recinto de destino no existe o está inactivo." };

  const cantTexto = opciones.cantidad === undefined || opciones.cantidad === "" ? animal.cantidad : opciones.cantidad;
  const cant = entero(cantTexto);
  if (cant === "error" || cant === null || cant < 0) return { ok: false, error: "La cantidad trasladada debe ser un entero." };
  if (cant > animal.cantidad) return { ok: false, error: `El grupo tiene ${animal.cantidad} cabezas; no puedes trasladar ${cant}.` };
  if (cant === 0 && animal.cantidad > 0) return { ok: false, error: "La cantidad trasladada debe ser mayor a 0." };
  const parcial = cant < animal.cantidad;
  const motivo = texto(opciones.motivo);

  const aviso = await avisoDeCapacidad(recintoDestinoId, cant, parcial ? undefined : animalId);

  try {
    await prisma.$transaction(async (tx) => {
      if (!parcial) {
        await tx.trasladoAnimal.create({
          data: { animal_id: animalId, recinto_origen_id: animal.recinto_id, recinto_destino_id: recintoDestinoId, cantidad: cant, motivo, creado_por: s.id },
        });
        await tx.animal.update({ where: { id: animalId }, data: { recinto_id: recintoDestinoId, actualizado_por: s.id } });
        return;
      }

      // Grupo que recibe: el mismo nombre y categoría en el recinto destino, o uno nuevo.
      let receptor = await tx.animal.findFirst({
        where: { recinto_id: recintoDestinoId, nombre: animal.nombre, categoria_id: animal.categoria_id, activo: true },
      });
      if (!receptor) {
        receptor = await tx.animal.create({
          data: {
            nombre: animal.nombre, categoria_id: animal.categoria_id, recinto_id: recintoDestinoId, cantidad: 0,
            especie: animal.especie, raza: animal.raza, sexo: animal.sexo, estado: animal.estado,
            observaciones: `Separado de ${animal.nombre}`, creado_por: s.id,
          },
        });
      }
      const ahora = new Date();
      const salida = await tx.movimientoAnimal.create({
        data: { animal_id: animalId, tipo: "traslado_salida", cantidad: cant, fecha: ahora, motivo: motivo ?? `A ${destino.nombre}`, creado_por: s.id },
      });
      const entrada = await tx.movimientoAnimal.create({
        data: { animal_id: receptor.id, tipo: "traslado_entrada", cantidad: cant, fecha: ahora, motivo: motivo ?? "Traslado parcial", contraparte_id: salida.id, creado_por: s.id },
      });
      await tx.movimientoAnimal.update({ where: { id: salida.id }, data: { contraparte_id: entrada.id } });
      await tx.trasladoAnimal.create({
        data: { animal_id: receptor.id, recinto_origen_id: animal.recinto_id, recinto_destino_id: recintoDestinoId, cantidad: cant, motivo, creado_por: s.id },
      });
      await recalcularCenso(tx, animalId, s.id, animal.nombre);
      await recalcularCenso(tx, receptor.id, s.id, receptor.nombre);
    });
  } catch (err) {
    if (err instanceof SaldoNegativoError) return { ok: false, error: err.message };
    throw err;
  }

  await registrarAuditoria({
    usuario_id: s.id, entidad: "animal", entidad_id: animalId, accion: parcial ? "trasladar_parcial" : "trasladar",
    datos_antes: { recinto_id: animal.recinto_id, cantidad: animal.cantidad },
    datos_despues: { recinto_id: recintoDestinoId, cantidad: cant, motivo },
  });
  revalidatePath(RUTA);
  return { ok: true, aviso };
}

export async function cambiarEstadoAnimal(id: string, activo: boolean): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "Necesitas rol de supervisor." };
  await prisma.animal.update({ where: { id }, data: { activo, actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "animal", entidad_id: id, accion: activo ? "activar" : "desactivar" });
  revalidatePath(RUTA);
  return { ok: true };
}

// ============================================================ NOVEDADES DEL CENSO (kardex de animales)

export async function registrarNovedadAnimal(e: {
  animal_id: string;
  tipo: string;
  cantidad: string | number;
  fecha: string; // YYYY-MM-DD (Bogotá)
  motivo?: string | null;
  valor?: string | number | null;
  tercero?: string | null;
}): Promise<Resultado> {
  const s = await granja();
  if (!s) return { ok: false, error: SIN_PERMISO_GRANJA };

  if (!NOVEDADES_ANIMAL.includes(e.tipo as TipoMovAnimal)) return { ok: false, error: "Elige el tipo de novedad." };
  const tipo = e.tipo as TipoMovAnimal;

  const animal = await prisma.animal.findUnique({ where: { id: e.animal_id ?? "" } });
  if (!animal || !animal.activo) return { ok: false, error: "Elige el grupo." };

  const cantidad = entero(e.cantidad);
  const minimo = tipo === "ajuste" ? 0 : 1;
  if (cantidad === "error" || cantidad === null || cantidad < minimo) {
    return { ok: false, error: tipo === "ajuste" ? "Escribe las cabezas contadas (0 o más)." : "La cantidad debe ser un entero mayor a 0." };
  }

  const fecha = fechaDelHecho(e.fecha, fechaBogota());
  if (!fecha) return { ok: false, error: "Indica la fecha en que ocurrió (no puede ser futura)." };

  const motivo = texto(e.motivo);
  if (MOTIVO_OBLIGATORIO_ANIMAL.includes(tipo) && !motivo) {
    return { ok: false, error: tipo === "muerte" ? "Escribe la causa de la muerte." : "Escribe el motivo." };
  }

  const valor = entero(e.valor);
  if (valor === "error" || (valor !== null && valor < 0)) return { ok: false, error: "El valor debe ser un entero en pesos." };

  let saldo: number;
  let movId = "";
  try {
    saldo = await prisma.$transaction(async (tx) => {
      movId = (await tx.movimientoAnimal.create({
        data: { animal_id: animal.id, tipo, cantidad, fecha, motivo, valor, tercero: texto(e.tercero), creado_por: s.id },
      })).id;
      const nuevo = await recalcularCenso(tx, animal.id, s.id, animal.nombre);
      // Un individuo (o el último de un grupo) que muere queda marcado como fallecido.
      if (nuevo === 0 && tipo === "muerte") {
        await tx.animal.update({ where: { id: animal.id }, data: { estado: "fallecido" } });
      }
      return nuevo;
    });
  } catch (err) {
    if (err instanceof SaldoNegativoError) return { ok: false, error: err.message };
    throw err;
  }

  await registrarAuditoria({
    usuario_id: s.id, entidad: "animal", entidad_id: animal.id, accion: `novedad_${tipo}`,
    datos_antes: { cantidad: animal.cantidad },
    datos_despues: { cantidad: saldo, tipo, movidas: cantidad, fecha: e.fecha, motivo, valor },
  });
  revalidatePath(RUTA);
  return { ok: true, id: movId, aviso: `${animal.nombre}: ${animal.cantidad} → ${saldo} cabezas.` };
}

/** Máximo de fotos por novedad (p. ej. del animal que murió). */
const MAX_FOTOS_NOVEDAD = 6;

/**
 * Anexa fotos a una novedad de MUERTE (al registrarla o después). FormData: novedad_id y "fotos".
 * Las fotos llegan comprimidas desde el celular.
 */
export async function agregarFotosNovedad(form: FormData): Promise<Resultado> {
  const s = await granja();
  if (!s) return { ok: false, error: SIN_PERMISO_GRANJA };
  const id = String(form.get("novedad_id") ?? "");
  const mov = await prisma.movimientoAnimal.findUnique({ where: { id }, include: { animal: { select: { nombre: true } }, _count: { select: { fotos: true } } } });
  if (!mov) return { ok: false, error: "Novedad no encontrada." };
  if (mov.tipo !== "muerte") return { ok: false, error: "Las fotos se anexan a las novedades de muerte." };
  if (mov.anulado) return { ok: false, error: "La novedad está anulada." };
  const cupo = MAX_FOTOS_NOVEDAD - mov._count.fotos;
  if (cupo <= 0) return { ok: false, error: `Esta novedad ya tiene ${MAX_FOTOS_NOVEDAD} fotos.` };
  const fotos = await leerFotosForm(form, s.id, cupo);
  if (typeof fotos === "string") return { ok: false, error: fotos === `Máximo ${cupo} fotos.` ? `Solo caben ${cupo} foto(s) más (máximo ${MAX_FOTOS_NOVEDAD}).` : fotos };
  if (!fotos.length) return { ok: false, error: "Agrega al menos una foto." };
  await prisma.fotoGranja.createMany({ data: fotos.map((f) => ({ ...f, movimiento_animal_id: mov.id })) });
  await registrarAuditoria({ usuario_id: s.id, entidad: "animal", entidad_id: mov.animal_id, accion: "fotos_novedad", datos_despues: { novedad: mov.id, tipo: mov.tipo, fotos: fotos.length } });
  revalidatePath(RUTA);
  return { ok: true, aviso: `${fotos.length} foto(s) anexada(s) a la muerte de ${mov.animal.nombre}.` };
}

/** Anula una novedad (y su pareja si es un traslado parcial). Solo administrador. Nada se borra. */
export async function anularNovedadAnimal(id: string, motivo: string): Promise<Resultado> {
  const s = await admin();
  if (!s) return { ok: false, error: "Solo el administrador puede anular novedades." };
  const m = texto(motivo);
  if (!m) return { ok: false, error: "Escribe el motivo de la anulación." };

  const mov = await prisma.movimientoAnimal.findUnique({ where: { id }, include: { animal: { select: { nombre: true } } } });
  if (!mov) return { ok: false, error: "Novedad no encontrada." };
  if (mov.anulado) return { ok: false, error: "La novedad ya estaba anulada." };
  if (mov.tipo === "saldo_inicial" && mov.creado_por === "migracion") {
    return { ok: false, error: "El saldo inicial del kardex no se anula; si el censo está mal, registra un ajuste por conteo." };
  }

  const ids = [mov.id, ...(mov.contraparte_id ? [mov.contraparte_id] : [])];
  try {
    await prisma.$transaction(async (tx) => {
      const afectados = await tx.movimientoAnimal.findMany({ where: { id: { in: ids } }, include: { animal: { select: { nombre: true } } } });
      await tx.movimientoAnimal.updateMany({
        where: { id: { in: ids } },
        data: { anulado: true, motivo_anulacion: m, anulado_por: s.id, anulado_en: new Date(), actualizado_por: s.id },
      });
      for (const a of afectados) await recalcularCenso(tx, a.animal_id, s.id, a.animal.nombre);
    });
  } catch (err) {
    if (err instanceof SaldoNegativoError) return { ok: false, error: `No se puede anular: ${err.message}` };
    throw err;
  }

  await registrarAuditoria({
    usuario_id: s.id, entidad: "movimiento_animal", entidad_id: id, accion: "anular",
    datos_antes: { tipo: mov.tipo, cantidad: mov.cantidad, grupo: mov.animal.nombre }, datos_despues: { motivo: m },
  });
  revalidatePath(RUTA);
  return { ok: true };
}

// ============================================================ ALIMENTOS + KARDEX

interface EntradaAlimento {
  nombre: string;
  tipo?: string | null;
  unidad_medida: string;
  costo_unitario?: string | number | null;
  equivalencia_g?: string | number | null;
  /** Se consume en la unidad de compra (heno por paca); si no, en gramos. Exige equivalencia_g. */
  consumo_en_unidad_compra?: boolean;
}

export async function crearAlimento(e: EntradaAlimento): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "Necesitas rol de supervisor." };

  const nombre = e.nombre?.trim();
  if (!nombre) return { ok: false, error: "El nombre del alimento es obligatorio." };
  const unidad = e.unidad_medida?.trim();
  if (!unidad) return { ok: false, error: "Indica la unidad de compra (bulto, kg, litro, unidad...)." };

  const repetido = await prisma.alimento.findFirst({ where: { nombre } });
  if (repetido) return { ok: false, error: `Ya existe un alimento llamado "${nombre}".` };

  const costo = entero(e.costo_unitario);
  if (costo === "error" || (costo !== null && costo < 0)) return { ok: false, error: "El costo debe ser un entero en pesos." };
  const equiv = entero(e.equivalencia_g);
  if (equiv === "error" || (equiv !== null && equiv <= 0)) return { ok: false, error: "La equivalencia debe ser un entero mayor a 0." };
  if (e.consumo_en_unidad_compra && equiv === null) return { ok: false, error: "Para consumir en la unidad de compra hay que declarar cuántos gramos trae (equivalencia)." };

  const a = await prisma.alimento.create({
    data: { nombre, tipo: texto(e.tipo), unidad_medida: unidad, costo_unitario: costo, equivalencia_g: equiv, consumo_en_unidad_compra: !!e.consumo_en_unidad_compra, creado_por: s.id },
  });

  await registrarAuditoria({ usuario_id: s.id, entidad: "alimento", entidad_id: a.id, accion: "crear", datos_despues: { nombre, unidad, costo, equiv } });
  revalidatePath(RUTA);
  return { ok: true, id: a.id };
}

export async function editarAlimento(id: string, cambios: EntradaAlimento): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "Necesitas rol de supervisor." };

  const antes = await prisma.alimento.findUnique({ where: { id } });
  if (!antes) return { ok: false, error: "Alimento no encontrado." };

  const nombre = cambios.nombre?.trim();
  if (!nombre) return { ok: false, error: "El nombre no puede quedar vacío." };
  const unidad = cambios.unidad_medida?.trim();
  if (!unidad) return { ok: false, error: "Indica la unidad de compra." };

  const costo = entero(cambios.costo_unitario);
  if (costo === "error" || (costo !== null && costo < 0)) return { ok: false, error: "El costo debe ser un entero en pesos." };
  const equiv = entero(cambios.equivalencia_g);
  if (equiv === "error" || (equiv !== null && equiv <= 0)) return { ok: false, error: "La equivalencia debe ser un entero mayor a 0." };
  // Catálogos no envía este campo: si no llega, se conserva el que tenía.
  const consumoCompra = cambios.consumo_en_unidad_compra ?? antes.consumo_en_unidad_compra;
  if (consumoCompra && equiv === null) return { ok: false, error: "Para consumir en la unidad de compra hay que declarar cuántos gramos trae (equivalencia)." };

  await prisma.alimento.update({
    where: { id },
    data: { nombre, tipo: texto(cambios.tipo), unidad_medida: unidad, costo_unitario: costo, equivalencia_g: equiv, consumo_en_unidad_compra: consumoCompra, actualizado_por: s.id },
  });

  await registrarAuditoria({
    usuario_id: s.id, entidad: "alimento", entidad_id: id, accion: "editar",
    datos_antes: { nombre: antes.nombre, unidad: antes.unidad_medida, costo: antes.costo_unitario, equiv: antes.equivalencia_g, consumo_en_unidad_compra: antes.consumo_en_unidad_compra },
    datos_despues: { nombre, unidad, costo, equiv, consumo_en_unidad_compra: consumoCompra },
  });
  revalidatePath(RUTA);
  return { ok: true };
}

export async function cambiarEstadoAlimento(id: string, activo: boolean): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "Necesitas rol de supervisor." };
  await prisma.alimento.update({ where: { id }, data: { activo, actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "alimento", entidad_id: id, accion: activo ? "activar" : "desactivar" });
  revalidatePath(RUTA);
  return { ok: true };
}

const TIPOS_MOV = ["entrada", "salida", "ajuste"] as const;

export async function registrarMovimientoAlimento(e: {
  alimento_id: string;
  tipo: string;
  cantidad: string | number;
  unidad: string;
  motivo?: string;
  costo?: string | number | null;
}): Promise<Resultado> {
  const s = await granja();
  if (!s) return { ok: false, error: SIN_PERMISO_GRANJA };

  if (!TIPOS_MOV.includes(e.tipo as (typeof TIPOS_MOV)[number])) return { ok: false, error: "Tipo de movimiento no válido." };
  const tipo = e.tipo as (typeof TIPOS_MOV)[number];

  const alimento = await prisma.alimento.findUnique({ where: { id: e.alimento_id } });
  if (!alimento) return { ok: false, error: "Alimento no encontrado." };

  const cantidad = parseCantidad(e.cantidad);
  if (cantidad === null || cantidad < 0) return { ok: false, error: "La cantidad debe ser un número mayor o igual a 0." };

  const base = aBase(cantidad, e.unidad, alimento);
  if (base === null) {
    return { ok: false, error: `No se puede convertir "${e.unidad}" para ${alimento.nombre}. Declara cuántos gramos trae un ${alimento.unidad_medida}.` };
  }

  const costo = entero(e.costo);
  if (costo === "error" || (costo !== null && costo < 0)) return { ok: false, error: "El costo debe ser un entero en pesos." };

  const saldo = await prisma.$transaction(async (tx) => {
    await tx.movimientoAlimento.create({
      data: {
        alimento_id: alimento.id,
        tipo,
        cantidad_base: base,
        motivo: texto(e.motivo),
        costo: costo ?? (tipo === "entrada" ? costoCOP(base, alimento) : null),
        creado_por: s.id,
      },
    });
    return recalcularExistencia(tx, alimento.id, s.id);
  });

  await registrarAuditoria({
    usuario_id: s.id, entidad: "alimento", entidad_id: alimento.id, accion: `movimiento_${tipo}`,
    datos_despues: { cantidad_base: base, unidad: e.unidad, saldo, motivo: texto(e.motivo) },
  });
  revalidatePath(RUTA);
  return { ok: true, aviso: saldo < 0 ? "El inventario quedó en negativo. Revisa el conteo físico." : undefined };
}

// ============================================================ COMPRAS DE ALIMENTO

/** Rubro de gasto de las compras de alimento. Es de la unidad GRANJA: si no existe, se crea dentro de ese grupo. */
/** Rubro de medicamentos de la granja (MEDICAMENTOS o VETERINARIA bajo GRANJA); si no hay, GRANJA › OTROS. */
async function rubroMedicamentos(tx: Tx, usuarioId: string): Promise<string> {
  const granja = await tx.rubroGasto.findFirst({ where: { nombre: { equals: "GRANJA", mode: "insensitive" } } });
  const med = granja
    ? await tx.rubroGasto.findFirst({ where: { padre_id: granja.id, OR: [{ nombre: { contains: "MEDICAMENT", mode: "insensitive" } }, { nombre: { contains: "VETERINAR", mode: "insensitive" } }] } })
    : null;
  return med?.id ?? (await rubroGranjaOtros(tx, usuarioId));
}

/** GRANJA › OTROS (o, si no existe, el de alimento de animales). */
async function rubroGranjaOtros(tx: Tx, usuarioId: string): Promise<string> {
  const granja = await tx.rubroGasto.findFirst({ where: { nombre: { equals: "GRANJA", mode: "insensitive" } } });
  const otros = granja ? await tx.rubroGasto.findFirst({ where: { padre_id: granja.id, nombre: { equals: "OTROS", mode: "insensitive" } } }) : null;
  return otros?.id ?? (await rubroAlimentoAnimales(tx, usuarioId));
}

async function rubroAlimentoAnimales(tx: Tx, usuarioId: string): Promise<string> {
  const existente = await tx.rubroGasto.findFirst({
    where: { nombre: { equals: "ALIMENTO DE ANIMALES", mode: "insensitive" } },
  });
  if (existente) return existente.id;

  const insumos = await tx.rubroGasto.findFirst({
    where: { nombre: { equals: "GRANJA", mode: "insensitive" }, nivel: "grupo" },
  });
  const nuevo = await tx.rubroGasto.create({
    data: insumos
      ? { nombre: "ALIMENTO DE ANIMALES", nivel: "rubro", padre_id: insumos.id, orden: 99, creado_por: usuarioId }
      : { nombre: "ALIMENTO DE ANIMALES", nivel: "grupo", orden: 99, creado_por: usuarioId },
  });
  return nuevo.id;
}

export async function registrarCompraAlimento(e: {
  proveedor_id?: string | null;
  /** Proveedor nuevo: se crea si no existe uno con ese nombre. */
  proveedor_nombre?: string | null;
  fecha: string; // YYYY-MM-DD (Bogotá)
  numero_factura?: string | null;
  observaciones?: string | null;
  lineas: {
    alimento_id: string; cantidad: string | number; precio_unitario: string | number;
    /** Si la línea viene de una factura cargada: su descripción, su valor exacto y las unidades de la app por unidad de factura. */
    descripcion_factura?: string | null; subtotal_factura?: number | null; factor?: number | null;
  }[];
  /** Factura cargada (ZIP/XML o foto): soporte, NIT del proveedor y vencimiento. */
  archivo_id?: string | null;
  proveedor_nit?: string | null;
  fecha_vencimiento?: string | null;
  /** Medicamentos e insumos de la misma factura: entran a su inventario y van en un egreso aparte. */
  insumos_lineas?: { insumo_id: string; cantidad: number; total: number; descripcion_factura?: string | null; factor?: number | null }[];
  /** Líneas de la factura que no son ni alimento ni insumo: van en un egreso aparte. */
  otras_lineas?: { descripcion: string; total: number }[];
}): Promise<Resultado> {
  const s = await granja();
  if (!s) return { ok: false, error: SIN_PERMISO_GRANJA };

  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha ?? "")) return { ok: false, error: "Indica la fecha de la compra." };
  const fecha = new Date(`${e.fecha}T12:00:00-05:00`);
  if (Number.isNaN(fecha.getTime())) return { ok: false, error: "Fecha no válida." };
  if (fecha.getTime() > Date.now() + 24 * 3600 * 1000) return { ok: false, error: "La fecha de la compra no puede ser futura." };

  const nombreProveedor = texto(e.proveedor_nombre);
  if (!e.proveedor_id && !nombreProveedor) return { ok: false, error: "Indica el proveedor." };

  // Cantidades y precios como los escribe la persona ("2,5" bultos, "$ 132.300").
  const entradas = [];
  for (const l of e.lineas ?? []) {
    const cantidad = parseCantidad(l.cantidad);
    const precio = entero(l.precio_unitario);
    if (cantidad === null) return { ok: false, error: "Hay una cantidad que no es un número." };
    if (precio === null || precio === "error") return { ok: false, error: "Hay un precio vacío o que no es un entero en pesos." };
    entradas.push({ alimento_id: l.alimento_id, cantidad, precio_unitario: precio, subtotal_factura: l.subtotal_factura ?? null });
  }

  const nit = limpiarNit(e.proveedor_nit);
  const otras = (e.otras_lineas ?? []).filter((o) => o.descripcion?.trim() && Number.isInteger(o.total) && o.total > 0);
  const insEnt = e.insumos_lineas ?? [];
  if (insEnt.some((l) => !l.insumo_id)) return { ok: false, error: "Escoge el medicamento o insumo de cada línea (o créalo)." };
  for (const l of insEnt) {
    if (!(Number(l.cantidad) > 0)) return { ok: false, error: "Hay un medicamento o insumo sin cantidad." };
    if (!Number.isInteger(l.total) || l.total < 0) return { ok: false, error: "Hay un medicamento o insumo sin valor." };
  }
  const insumos = insEnt.length ? await prisma.insumoGranja.findMany({ where: { id: { in: insEnt.map((l) => l.insumo_id) }, activo: true } }) : [];
  if (insumos.length !== new Set(insEnt.map((l) => l.insumo_id)).size) return { ok: false, error: "Hay un medicamento o insumo que no existe o está inactivo." };
  const insumoDe = new Map(insumos.map((i) => [i.id, i]));

  // Una factura puede traer solo medicamentos u otros: entonces no hay compra de alimento.
  const soloOtros = entradas.length === 0 && (insEnt.length > 0 || otras.length > 0);
  const alimentos = soloOtros ? [] : await prisma.alimento.findMany({ where: { id: { in: entradas.map((x) => x.alimento_id) }, activo: true } });
  const calc = soloOtros ? { ok: true as const, lineas: [], total: 0 } : calcularLineasCompra(entradas, alimentos);
  if (!calc.ok) return { ok: false, error: calc.error };
  const cambiosPrecio = preciosQueCambian(calc.lineas, alimentos);
  const nombreDe = new Map(alimentos.map((a) => [a.id, a.nombre]));
  const vence = /^\d{4}-\d{2}-\d{2}$/.test(e.fecha_vencimiento ?? "") ? new Date(`${e.fecha_vencimiento}T00:00:00Z`) : null;
  const archivo = e.archivo_id ? await prisma.facturaArchivo.findUnique({ where: { id: e.archivo_id }, select: { id: true } }) : null;

  const r = await prisma.$transaction(async (tx) => {
    let proveedorId = e.proveedor_id || null;
    if (proveedorId) {
      if (!(await tx.proveedor.findUnique({ where: { id: proveedorId } }))) throw new Error("Proveedor no encontrado.");
    } else {
      const existente = await tx.proveedor.findFirst({ where: { nombre: { equals: nombreProveedor!, mode: "insensitive" } } });
      proveedorId = existente ? existente.id : (await tx.proveedor.create({ data: { nombre: nombreProveedor!, nit_cedula: nit, creado_por: s.id } })).id;
    }

    const factura = texto(e.numero_factura);
    const comun = { proveedor_id: proveedorId, fecha_gasto: fecha, estado: "pendiente" as const, numero_factura: factura, fecha_vencimiento: vence, soporte_archivo: archivo ? urlArchivo(archivo.id) : null, creado_por: s.id };

    // 1) Alimentos: gasto + compra + entrada al kardex de alimentos.
    let compraId: string | null = null;
    const saldos: { alimento_id: string; saldo: number }[] = [];
    if (calc.lineas.length) {
      const gasto = await tx.gasto.create({
        data: {
          ...comun,
          rubro_gasto_id: await rubroAlimentoAnimales(tx, s.id),
          descripcion: `Compra de alimento${factura ? ` · factura ${factura}` : ""} · ${calc.lineas.map((l) => nombreDe.get(l.alimento_id)).join(", ")}`,
          // El parque no es responsable de IVA: el IVA pagado es costo, va dentro de la base.
          base_gravable: calc.total,
          total: calc.total,
        },
      });
      const compra = await tx.compraAlimento.create({
        data: {
          proveedor_id: proveedorId, fecha_compra: fecha, numero_factura: factura, observaciones: texto(e.observaciones),
          total: calc.total, gasto_id: gasto.id, creado_por: s.id,
          detalle: { create: calc.lineas.map((l) => ({ ...l, creado_por: s.id })) },
        },
      });
      compraId = compra.id;
      for (const l of calc.lineas) {
        await tx.movimientoAlimento.create({
          data: { alimento_id: l.alimento_id, tipo: "entrada", cantidad_base: l.cantidad_base, fecha, costo: l.subtotal, motivo: `Compra${factura ? ` factura ${factura}` : ""}`, compra_id: compra.id, creado_por: s.id },
        });
        saldos.push({ alimento_id: l.alimento_id, saldo: await recalcularExistencia(tx, l.alimento_id, s.id) });
      }
      // Decisión del responsable: el costo del alimento pasa a ser el de la última compra.
      for (const c of cambiosPrecio) {
        await tx.alimento.update({ where: { id: c.alimento_id }, data: { costo_unitario: c.despues, actualizado_por: s.id } });
      }
    }

    // 2) Medicamentos e insumos: gasto aparte + compra en el kardex de insumos de la granja.
    if (insEnt.length) {
      const valor = insEnt.reduce((t, l) => t + l.total, 0);
      await tx.gasto.create({
        data: {
          ...comun,
          rubro_gasto_id: await rubroMedicamentos(tx, s.id),
          descripcion: `Medicamentos e insumos${factura ? ` · factura ${factura}` : ""} · ${insEnt.map((l) => insumoDe.get(l.insumo_id)!.nombre).join(", ")}`,
          base_gravable: valor, total: valor,
        },
      });
      for (const l of insEnt) {
        await tx.movimientoInsumo.create({
          data: {
            insumo_id: l.insumo_id, tipo: "compra", cantidad: Number(l.cantidad), fecha, valor: l.total, proveedor_id: proveedorId,
            motivo: `Compra${factura ? ` factura ${factura}` : ""}`, creado_por: s.id,
          },
        });
      }
      for (const id of new Set(insEnt.map((l) => l.insumo_id))) await recalcularInsumo(tx, id, s.id);
    }

    // 3) Lo que no es alimento ni insumo: egreso aparte en GRANJA › OTROS (se reclasifica si hace falta).
    if (otras.length) {
      const valor = otras.reduce((t, o) => t + o.total, 0);
      await tx.gasto.create({
        data: {
          ...comun,
          rubro_gasto_id: await rubroGranjaOtros(tx, s.id),
          descripcion: `Factura${factura ? ` ${factura}` : ""} · otros: ${otras.map((o) => o.descripcion.trim()).join(", ")}`,
          base_gravable: valor, total: valor,
        },
      });
    }

    // Aprende qué es cada producto de la factura para la próxima vez.
    await aprenderEquivalenciasTx(tx, nit, [
      ...(e.lineas ?? []).filter((l) => l.descripcion_factura).map((l) => ({ descripcion: l.descripcion_factura!, alimento_id: l.alimento_id, insumo_id: null, factor: Number(l.factor) || 1, excluir: false })),
      ...insEnt.filter((l) => l.descripcion_factura).map((l) => ({ descripcion: l.descripcion_factura!, alimento_id: null, insumo_id: l.insumo_id, factor: Number(l.factor) || 1, excluir: false })),
      ...otras.map((o) => ({ descripcion: o.descripcion, alimento_id: null, insumo_id: null, factor: 1, excluir: true })),
    ], s.id);

    return { ok: true as const, compraId, saldos };
  }).catch((err: Error) => ({ ok: false as const, compraId: null, saldos: [] as { alimento_id: string; saldo: number }[], error: err.message }));

  if (!r.ok) return { ok: false, error: "No se pudo registrar la compra. Revisa el proveedor e intenta de nuevo." };
  const { compraId, saldos } = r;

  await registrarAuditoria({
    usuario_id: s.id, entidad: "compra_alimento", entidad_id: compraId ?? archivo?.id ?? "factura", accion: "crear",
    datos_despues: {
      total: calc.total, lineas: calc.lineas.map((l) => ({ ...l })), cambios_precio: cambiosPrecio,
      insumos: insEnt.map((l) => ({ insumo: insumoDe.get(l.insumo_id)?.nombre, cantidad: l.cantidad, total: l.total })), otras,
    },
  });
  revalidatePath("/admin/granja/insumos");
  revalidatePath(RUTA);
  revalidatePath("/admin/gastos");

  const avisos: string[] = [];
  if (cambiosPrecio.length > 0) {
    avisos.push(`Costo actualizado: ${cambiosPrecio.map((c) => nombreDe.get(c.alimento_id)).join(", ")}.`);
  }
  const negativos = saldos.filter((x) => x.saldo < 0).map((x) => nombreDe.get(x.alimento_id));
  if (negativos.length > 0) avisos.push(`Siguen en negativo: ${negativos.join(", ")}. Haz un ajuste por conteo físico.`);
  return { ok: true, aviso: avisos.join(" ") || undefined };
}

/** Anula la compra: devuelve el inventario con una salida de compensación y anula su gasto. Solo administrador. */
export async function anularCompraAlimento(id: string, motivo: string): Promise<Resultado> {
  const s = await admin();
  if (!s) return { ok: false, error: "Solo el administrador puede anular compras." };

  const motivoLimpio = texto(motivo);
  if (!motivoLimpio) return { ok: false, error: "Indica el motivo de la anulación (queda en la auditoría)." };

  const compra = await prisma.compraAlimento.findUnique({ where: { id }, include: { detalle: true, gasto: true } });
  if (!compra) return { ok: false, error: "Compra no encontrada." };
  if (compra.estado === "anulada") return { ok: false, error: "Esa compra ya está anulada." };
  if (compra.gasto?.estado === "pagado") {
    return { ok: false, error: "El gasto de esta compra ya está pagado. Resuelve primero el pago en Gastos y anúlalo allá." };
  }

  const saldos = await prisma.$transaction(async (tx) => {
    await tx.compraAlimento.update({
      where: { id },
      data: { estado: "anulada", motivo_anulacion: motivoLimpio, actualizado_por: s.id },
    });
    if (compra.gasto && compra.gasto.estado !== "anulado") {
      await tx.gasto.update({ where: { id: compra.gasto.id }, data: { estado: "anulado", actualizado_por: s.id } });
    }
    // Compensación en el kardex: nunca se borra la entrada original.
    const saldos: number[] = [];
    for (const l of compra.detalle) {
      await tx.movimientoAlimento.create({
        data: {
          alimento_id: l.alimento_id,
          tipo: "salida",
          cantidad_base: l.cantidad_base,
          motivo: `Anulación de compra · ${motivoLimpio}`,
          compra_id: compra.id,
          creado_por: s.id,
        },
      });
      saldos.push(await recalcularExistencia(tx, l.alimento_id, s.id));
    }
    return saldos;
  });

  await registrarAuditoria({
    usuario_id: s.id, entidad: "compra_alimento", entidad_id: id, accion: "anular",
    datos_antes: { total: compra.total, estado: compra.estado },
    datos_despues: { motivo: motivoLimpio },
  });
  if (compra.gasto) {
    await registrarAuditoria({
      usuario_id: s.id, entidad: "gasto", entidad_id: compra.gasto.id, accion: "anular",
      datos_despues: { motivo: `Anulación de compra de alimento · ${motivoLimpio}` },
    });
  }
  revalidatePath(RUTA);
  revalidatePath("/admin/gastos");
  return {
    ok: true,
    aviso: saldos.some((x) => x < 0) ? "Algún alimento quedó en negativo: ya se había consumido parte de la compra." : undefined,
  };
}

// ============================================================ RACIONES (dieta)

const MODOS = ["individual", "grupal"] as const;
const FRECUENCIAS = ["diaria", "semanal", "quincenal", "mensual"] as const;

interface EntradaRacion {
  destino: "animal" | "categoria";
  destino_id: string;
  alimento_id: string;
  cantidad: string | number;
  unidad: string;
  modo: string;
  frecuencia: string;
  horario?: string | null;
  observaciones?: string | null;
  /** Turnos propios; vacío = los de la categoría. */
  franjas?: string[];
}

/**
 * La cantidad se guarda SIEMPRE en unidad base y como ENTERO (g, ml o und): 0,5 paca de 15 kg
 * se guarda como 7500 g. Lo que escribe el usuario viene en la unidad de consumo.
 */
function normalizarCantidad(cantidad: number, unidad: string, alimento: AlimentoUnidad): { cantidad: number; unidad: string } | null {
  const base = aBase(cantidad, unidad, alimento);
  if (base === null || base <= 0) return null;
  return { cantidad: base, unidad: unidadBase(alimento) };
}

export async function crearRacion(e: EntradaRacion): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "Necesitas rol de supervisor." };

  if (!e.destino_id) return { ok: false, error: "Elige a qué grupo o categoría se le da esta ración." };
  if (!e.alimento_id) return { ok: false, error: "Elige el alimento." };
  if (!MODOS.includes(e.modo as ModoRacion)) return { ok: false, error: "Indica si la ración es individual o grupal." };
  if (!FRECUENCIAS.includes(e.frecuencia as FrecuenciaRacion)) return { ok: false, error: "Frecuencia no válida." };

  const alimento = await prisma.alimento.findUnique({ where: { id: e.alimento_id } });
  if (!alimento) return { ok: false, error: "Alimento no encontrado." };

  const cantidad = parseCantidad(e.cantidad);
  if (cantidad === null || cantidad <= 0) return { ok: false, error: "La cantidad debe ser mayor a 0." };

  const unidad = unidadConsumo(alimento).unidad; // fija: gramos (paca para el heno)
  const norm = normalizarCantidad(cantidad, unidad, alimento);
  if (!norm) {
    return { ok: false, error: `Para usar decimales en ${alimento.nombre} hace falta declarar cuántos gramos trae un ${alimento.unidad_medida}.` };
  }

  // Una ración individual sobre una categoría se multiplicaría por el censo de CADA grupo,
  // que es justo lo que se espera; pero avisamos porque es fácil equivocarse.
  const aviso =
    e.destino === "categoria" && e.modo === "individual"
      ? "Ración individual sobre una categoría: la cantidad se multiplicará por las cabezas de cada grupo de esa categoría."
      : undefined;

  const r = await prisma.racion.create({
    data: {
      animal_id: e.destino === "animal" ? e.destino_id : null,
      categoria_animal_id: e.destino === "categoria" ? e.destino_id : null,
      alimento_id: e.alimento_id,
      cantidad: norm.cantidad,
      unidad: norm.unidad,
      modo: e.modo as ModoRacion,
      frecuencia: e.frecuencia as FrecuenciaRacion,
      horario: texto(e.horario),
      observaciones: texto(e.observaciones),
      franjas: franjasValidas(e.franjas),
      creado_por: s.id,
    },
  });

  await registrarAuditoria({
    usuario_id: s.id, entidad: "racion", entidad_id: r.id, accion: "crear",
    datos_despues: { alimento: alimento.nombre, cantidad: norm.cantidad, unidad: norm.unidad, modo: e.modo, frecuencia: e.frecuencia },
  });
  revalidatePath(RUTA);
  return { ok: true, aviso };
}

export async function editarRacion(
  id: string,
  cambios: { cantidad?: string | number; unidad?: string; modo?: string; frecuencia?: string; horario?: string | null; observaciones?: string | null; franjas?: string[] },
): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "Necesitas rol de supervisor." };

  const antes = await prisma.racion.findUnique({ where: { id }, include: { alimento: true } });
  if (!antes) return { ok: false, error: "Ración no encontrada." };

  const data: Prisma.RacionUpdateInput = { actualizado_por: s.id };

  if (cambios.cantidad !== undefined) {
    const cantidad = parseCantidad(cambios.cantidad);
    if (cantidad === null || cantidad <= 0) return { ok: false, error: "La cantidad debe ser mayor a 0." };
    const norm = normalizarCantidad(cantidad, unidadConsumo(antes.alimento).unidad, antes.alimento);
    if (!norm) return { ok: false, error: `Falta declarar cuántos gramos trae un ${antes.alimento.unidad_medida} de ${antes.alimento.nombre}.` };
    data.cantidad = norm.cantidad;
    data.unidad = norm.unidad;
  }

  if (cambios.modo !== undefined) {
    if (!MODOS.includes(cambios.modo as ModoRacion)) return { ok: false, error: "Modo no válido." };
    data.modo = cambios.modo as ModoRacion;
  }
  if (cambios.frecuencia !== undefined) {
    if (!FRECUENCIAS.includes(cambios.frecuencia as FrecuenciaRacion)) return { ok: false, error: "Frecuencia no válida." };
    data.frecuencia = cambios.frecuencia as FrecuenciaRacion;
  }
  if (cambios.franjas !== undefined) data.franjas = franjasValidas(cambios.franjas);
  if (cambios.horario !== undefined) data.horario = texto(cambios.horario);
  if (cambios.observaciones !== undefined) data.observaciones = texto(cambios.observaciones);

  await prisma.racion.update({ where: { id }, data });
  await registrarAuditoria({
    usuario_id: s.id, entidad: "racion", entidad_id: id, accion: "editar",
    datos_antes: { cantidad: antes.cantidad, unidad: antes.unidad, modo: antes.modo, frecuencia: antes.frecuencia },
    datos_despues: JSON.parse(JSON.stringify(cambios)),
  });
  revalidatePath(RUTA);
  return { ok: true };
}

export async function cambiarEstadoRacion(id: string, activo: boolean): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "Necesitas rol de supervisor." };
  await prisma.racion.update({ where: { id }, data: { activo, actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "racion", entidad_id: id, accion: activo ? "activar" : "desactivar" });
  revalidatePath(RUTA);
  return { ok: true };
}

// ============================================================ BITÁCORA DE ALIMENTACIÓN

const ESTADOS_ALIM = ["realizada", "parcial", "omitida"] as const;

export async function registrarAlimentacion(e: {
  racion_id?: string | null;
  animal_id?: string | null;
  categoria_animal_id?: string | null;
  alimento_id?: string | null;
  cantidad?: string | number;
  unidad?: string;
  estado?: string;
  motivo?: string | null;
  empleado_id?: string | null;
  observaciones?: string | null;
}): Promise<Resultado> {
  const s = await granja();
  if (!s) return { ok: false, error: SIN_PERMISO_GRANJA };

  const estado = ESTADOS_ALIM.includes(e.estado as (typeof ESTADOS_ALIM)[number])
    ? (e.estado as (typeof ESTADOS_ALIM)[number])
    : "realizada";

  // La ración da el contexto: a quién, qué alimento y cuánto tocaba.
  const racion = e.racion_id
    ? await prisma.racion.findUnique({ where: { id: e.racion_id }, include: { alimento: true, animal: true, categoria: true } })
    : null;
  if (e.racion_id && !racion) return { ok: false, error: "Ración no encontrada." };

  const alimentoId = racion?.alimento_id ?? texto(e.alimento_id);
  if (!alimentoId) return { ok: false, error: "Elige el alimento entregado." };
  const alimento = racion?.alimento ?? (await prisma.alimento.findUnique({ where: { id: alimentoId } }));
  if (!alimento) return { ok: false, error: "Alimento no encontrado." };

  const animalId = racion?.animal_id ?? texto(e.animal_id);
  const categoriaId = racion?.categoria_animal_id ?? texto(e.categoria_animal_id);
  if (!animalId && !categoriaId) return { ok: false, error: "Indica a qué grupo o categoría se le entregó el alimento." };

  const animal = animalId ? await prisma.animal.findUnique({ where: { id: animalId } }) : null;

  // Lo que tocaba según la dieta (para comparar planeado vs. entregado).
  let planeada: number | null = null;
  if (racion) {
    const cabezas = animal?.cantidad ?? (await cabezasDeCategoria(racion.categoria_animal_id));
    planeada = cantidadPorEntrega(
      { cantidad: racion.cantidad, unidad: racion.unidad, modo: racion.modo, frecuencia: racion.frecuencia },
      cabezas,
      alimento,
    );
  }

  let entregada = 0;
  if (estado === "omitida") {
    if (!texto(e.motivo)) return { ok: false, error: "Si no se alimentó, el motivo es obligatorio." };
  } else {
    const cantidad = parseCantidad(e.cantidad ?? "");
    if (cantidad === null || cantidad <= 0) return { ok: false, error: "Indica cuánto alimento se entregó." };
    const unidad = e.unidad?.trim() || racion?.unidad || alimento.unidad_medida;
    const base = aBase(cantidad, unidad, alimento);
    if (base === null) {
      return { ok: false, error: `No se puede convertir "${unidad}" para ${alimento.nombre}. Declara cuántos gramos trae un ${alimento.unidad_medida}.` };
    }
    entregada = base;
    if (estado === "parcial" && !texto(e.motivo)) return { ok: false, error: "En una entrega parcial el motivo es obligatorio." };
  }

  const costo = entregada > 0 ? costoCOP(entregada, alimento) : 0;
  const recintoId = animal?.recinto_id ?? null;

  const { saldo } = await prisma.$transaction(async (tx) => {
    const { saldo: saldoNuevo } = await registrarEntregaConKardex(tx, {
      racion_id: racion?.id,
      animal_id: animalId,
      categoria_animal_id: categoriaId,
      recinto_id: recintoId,
      alimento_id: alimento.id,
      cantidad_planeada: planeada,
      cantidad_entregada: entregada,
      costo,
      estado,
      motivo: texto(e.motivo),
      empleado_id: texto(e.empleado_id),
      usuario_id: s.id,
      observaciones: texto(e.observaciones),
      creado_por: s.id,
      motivoMovimiento: "Entrega a los animales",
    });
    return { saldo: saldoNuevo };
  });

  await registrarAuditoria({
    usuario_id: s.id, entidad: "alimentacion", entidad_id: alimento.id, accion: "registrar",
    datos_despues: { animal_id: animalId, categoria_id: categoriaId, entregada, planeada, estado, costo },
  });
  revalidatePath(RUTA);

  return {
    ok: true,
    aviso: saldo < 0 ? `${alimento.nombre} quedó con existencia negativa. Registra la compra o haz un ajuste por conteo.` : undefined,
  };
}

async function cabezasDeCategoria(categoriaId: string | null): Promise<number> {
  if (!categoriaId) return 0;
  const r = await prisma.animal.aggregate({ where: { categoria_id: categoriaId, activo: true }, _sum: { cantidad: true } });
  return r._sum.cantidad ?? 0;
}

/** Anula una entrega. No borra: marca el registro y devuelve el alimento al inventario. */
export async function anularAlimentacion(id: string, motivo: string): Promise<Resultado> {
  const s = await admin();
  if (!s) return { ok: false, error: "Solo un administrador puede anular un registro de alimentación." };

  const motivoLimpio = texto(motivo);
  if (!motivoLimpio) return { ok: false, error: "Indica el motivo de la anulación (queda en la auditoría)." };

  const reg = await prisma.registroAlimentacion.findUnique({ where: { id } });
  if (!reg) return { ok: false, error: "Registro no encontrado." };
  if (reg.anulado) return { ok: false, error: "Ese registro ya está anulado." };

  await prisma.$transaction(async (tx) => {
    await tx.registroAlimentacion.update({
      where: { id },
      data: { anulado: true, motivo_anulacion: motivoLimpio, actualizado_por: s.id },
    });
    // Compensación en el kardex: nunca se borra la salida original.
    if (reg.cantidad_entregada > 0) {
      await tx.movimientoAlimento.create({
        data: {
          alimento_id: reg.alimento_id,
          tipo: "entrada",
          cantidad_base: reg.cantidad_entregada,
          motivo: `Anulación de entrega · ${motivoLimpio}`,
          creado_por: s.id,
        },
      });
    }
    await recalcularExistencia(tx, reg.alimento_id, s.id);
  });

  await registrarAuditoria({
    usuario_id: s.id, entidad: "alimentacion", entidad_id: id, accion: "anular",
    datos_antes: { cantidad_entregada: reg.cantidad_entregada, estado: reg.estado },
    datos_despues: { motivo: motivoLimpio },
  });
  revalidatePath(RUTA);
  return { ok: true };
}

// ------------------------------------------------------------ planilla por turno

export interface FilaPlanilla {
  racion_id: string;
  /** animal_id, o "cat:<id>" si la ración es de toda una categoría. Agrupa las filas del cuadro. */
  destino_key: string;
  destino: string;
  categoria: string;
  alimento: string;
  alimento_id: string;
  consumoLibre: boolean;
  teoricoTexto: string;
  /** Lo teórico listo para el campo (en `unidad`). */
  sugerido: string;
  /** Lo mismo como número, para los totales del turno. */
  teoricoValor: number;
  unidad: string;
  /** Suplemento fuera de la dieta: se marca distinto en el cuadro. */
  suplemento: boolean;
  /** "Enfermedad · ordenó DRA. X · hasta 26/12/20", para el tooltip del suplemento. */
  detalleSuplemento: string | null;
  bodegaTexto: string | null;
  faltaEnBodega: boolean;
  /** La bodega está en 0 o negativa: se sugiere 0 hasta que se registre la entrada. */
  sinInventario: boolean;
  registrado: { id: string; realTexto: string; estado: string; automatico: boolean; motivo: string | null } | null;
}

/**
 * Alimento que se consume en su unidad de compra (heno por paca): UNA fila por categoría y
 * alimento, con lo teórico total de las raciones pendientes y una sola casilla para lo real.
 */
export interface BloquePlanilla {
  clave: string;
  categoria: string;
  alimento_id: string;
  alimento: string;
  unidad: string;
  /** Raciones (animales o grupos) del bloque en este turno, registradas o no. */
  animales: number;
  pendientes: number;
  teoricoTexto: string;
  sugerido: string;
  teoricoValor: number;
  bodegaTexto: string | null;
  faltaEnBodega: boolean;
  sinInventario: boolean;
  /** Solo si no queda ninguna pendiente: el total registrado y su estado. */
  registrado: { realTexto: string; estado: string } | null;
}

export interface Planilla {
  ok: boolean;
  error?: string;
  fecha: string;
  turnos: Array<{ franja: Franja; etiqueta: string; filas: FilaPlanilla[]; bloques: BloquePlanilla[] }>;
}

type RacionDePlanilla = RacionPlanilla & {
  existencia: number | null; animal_id: string | null; categoria_animal_id: string | null; recinto_id: string | null;
  suplemento: boolean; motivo_extra: "enfermedad" | "desnutricion" | "recuperacion" | "tratamiento" | "otro" | null;
  ordenado_por: string | null; vigente_hasta: Date | null; creado_en: Date;
};

/** Raciones que aplican en el día `fecha` (activas y dentro de su vigencia). */
async function racionesParaPlanilla(fecha: string): Promise<RacionDePlanilla[]> {
  const raciones = await prisma.racion.findMany({
    where: filtroVigencia(fecha),
    include: { alimento: true, categoria: true, animal: { include: { categoria: true } } },
  });
  const grupos = await prisma.animal.findMany({ where: { activo: true }, select: { categoria_id: true, cantidad: true } });
  const porCategoria = new Map<string, number>();
  for (const g of grupos) porCategoria.set(g.categoria_id, (porCategoria.get(g.categoria_id) ?? 0) + g.cantidad);
  return raciones
    .filter((r) => r.animal || r.categoria)
    .map((r) => ({
      id: r.id,
      destino: r.animal ? r.animal.nombre : `${r.categoria!.nombre} (categoría)`,
      categoria: r.animal ? r.animal.categoria.nombre : r.categoria!.nombre,
      cabezas: r.animal ? r.animal.cantidad : porCategoria.get(r.categoria_animal_id!) ?? 0,
      cantidad: r.cantidad,
      unidad: r.unidad,
      modo: r.modo,
      frecuencia: r.frecuencia,
      horario: r.horario,
      franjas: r.franjas,
      alimento: r.alimento,
      existencia: r.alimento.existencia_base,
      animal_id: r.animal_id,
      categoria_animal_id: r.categoria_animal_id,
      recinto_id: r.animal?.recinto_id ?? null,
      suplemento: r.tipo === "suplemento",
      motivo_extra: r.motivo_extra,
      ordenado_por: r.ordenado_por,
      vigente_hasta: r.vigente_hasta,
      creado_en: r.creado_en,
    }));
}

/** Lo que toca dar en cada turno del día, con lo que ya se registró. */
export async function cargarPlanilla(fecha: string): Promise<Planilla> {
  const vacia = { fecha, turnos: [] };
  const s = await granja();
  if (!s) return { ok: false, error: SIN_PERMISO_GRANJA, ...vacia };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { ok: false, error: "Fecha inválida.", ...vacia };
  if (fecha > fechaBogota()) return { ok: false, error: "No se puede registrar alimentación de un día que no ha llegado.", ...vacia };

  const raciones = await racionesParaPlanilla(fecha);
  const registros = await prisma.registroAlimentacion.findMany({
    where: {
      anulado: false, racion_id: { not: null }, franja: { not: null },
      fecha: { gte: new Date(`${fecha}T00:00:00-05:00`), lte: new Date(`${fecha}T23:59:59-05:00`) },
    },
    include: { alimento: true, racion: { select: { tipo: true } } },
  });
  // Lo ya registrado se cruza por destino + alimento + turno + tipo, no por ración: si la dieta
  // cambió "desde hoy" después de guardar el turno, ese turno sigue saliendo como registrado.
  const registrados = new Map<string, (typeof registros)[number]>();
  for (const x of registros) {
    registrados.set(claveRegistro({
      animal_id: x.animal_id, categoria_animal_id: x.categoria_animal_id, alimento_id: x.alimento_id,
      franja: x.franja!, suplemento: x.racion?.tipo === "suplemento",
    }), x);
  }

  const turnos = TODAS_LAS_FRANJAS.map((franja) => {
    const filas: FilaPlanilla[] = [];
    const enBloque = new Map<string, Array<{ r: (typeof raciones)[number]; teorico: number; reg: (typeof registros)[number] | undefined }>>();
    for (const r of raciones) {
      const teorico = teoricoEnFranja(r, franja);
      if (teorico === null) continue;
      if (r.suplemento && !suplementoAplicaEnTurno(r.creado_en, fecha, franja)) continue;
      const reg = registrados.get(claveRegistro({ ...r, alimento_id: r.alimento.id, franja, suplemento: r.suplemento }));
      if (vaEnBloque(r)) {
        // Grupos en 0 cabezas no entran al bloque: no comen y lo dejarían "parcial".
        if (teorico <= 0) continue;
        const clave = claveBloque(r.categoria, r.alimento.id);
        enBloque.set(clave, [...(enBloque.get(clave) ?? []), { r, teorico, reg }]);
        continue;
      }
      filas.push({
        racion_id: r.id,
        destino_key: r.animal_id ?? `cat:${r.categoria_animal_id}`,
        destino: r.destino,
        categoria: r.categoria,
        alimento: r.alimento.nombre,
        alimento_id: r.alimento.id,
        consumoLibre: esConsumoLibre(r.horario),
        teoricoTexto: textoPlanilla(teorico, r.alimento),
        sugerido: r.existencia !== null && r.existencia <= 0 ? "0" : aValorPlanilla(teorico, r.alimento),
        teoricoValor: Math.round((teorico / unidadPlanilla(r.alimento).base) * 100) / 100,
        suplemento: r.suplemento,
        detalleSuplemento: r.suplemento
          ? [etiquetaMotivoExtra(r.motivo_extra), r.ordenado_por ? `ordenó ${r.ordenado_por}` : null, r.vigente_hasta ? `hasta ${fechaAMD(r.vigente_hasta)}` : null].filter(Boolean).join(" · ")
          : null,
        unidad: unidadPlanilla(r.alimento).unidad,
        bodegaTexto: r.existencia === null ? null : textoCompra(Math.max(0, r.existencia), r.alimento),
        faltaEnBodega: r.existencia !== null && r.existencia > 0 && r.existencia < teorico,
        sinInventario: r.existencia !== null && r.existencia <= 0,
        registrado: reg
          ? { id: reg.id, realTexto: textoPlanilla(reg.cantidad_entregada, reg.alimento), estado: reg.estado, automatico: reg.automatico, motivo: reg.motivo }
          : null,
      });
    }
    filas.sort((a, b) => a.destino.localeCompare(b.destino) || a.alimento.localeCompare(b.alimento));

    const bloques: BloquePlanilla[] = [...enBloque.entries()].map(([clave, items]) => {
      const al = items[0].r.alimento;
      const pend = items.filter((x) => !x.reg);
      const teoricoPend = pend.reduce((t, x) => t + x.teorico, 0);
      const existencia = items[0].r.existencia;
      const sinInventario = existencia !== null && existencia <= 0;
      return {
        clave,
        categoria: items[0].r.categoria,
        alimento_id: al.id,
        alimento: al.nombre,
        unidad: unidadPlanilla(al).unidad,
        animales: items.length,
        pendientes: pend.length,
        teoricoTexto: textoPlanilla(teoricoPend, al),
        sugerido: sinInventario ? "0" : aValorPlanilla(teoricoPend, al),
        teoricoValor: Math.round((teoricoPend / unidadPlanilla(al).base) * 100) / 100,
        bodegaTexto: existencia === null ? null : textoCompra(Math.max(0, existencia), al),
        faltaEnBodega: existencia !== null && existencia > 0 && existencia < teoricoPend,
        sinInventario,
        registrado: pend.length === 0
          ? {
              realTexto: textoPlanilla(items.reduce((t, x) => t + (x.reg?.cantidad_entregada ?? 0), 0), al),
              estado: estadoDeBloque(items.map((x) => x.reg!.estado)),
            }
          : null,
      };
    }).sort((a, b) => a.categoria.localeCompare(b.categoria) || a.alimento.localeCompare(b.alimento));

    return { franja, etiqueta: ETIQUETA_FRANJA[franja], filas, bloques };
  }).filter((t) => t.filas.length > 0 || t.bloques.length > 0);

  return { ok: true, fecha, turnos };
}

/** Guarda las filas marcadas de un turno: lo REAL que se dio, con su salida de bodega. */
export async function guardarPlanilla(e: {
  fecha: string;
  franja: string;
  empleado_id?: string | null;
  filas: Array<{ racion_id: string; cantidad: string; nota?: string | null }>;
  /** Un bloque por categoría + alimento (heno): lo real TOTAL, que el servidor reparte entre sus raciones. */
  bloques?: Array<{ categoria: string; alimento_id: string; cantidad: string; nota?: string | null }>;
}): Promise<Resultado> {
  const s = await granja();
  if (!s) return { ok: false, error: SIN_PERMISO_GRANJA };
  const franja = TODAS_LAS_FRANJAS.find((f) => f === e.franja);
  if (!franja) return { ok: false, error: "Turno inválido." };
  const hoy = fechaBogota();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha) || e.fecha > hoy) return { ok: false, error: "Fecha inválida." };
  const bloquesIn = e.bloques ?? [];
  if (e.filas.length === 0 && bloquesIn.length === 0) return { ok: false, error: "Marca al menos una fila con el chulito." };

  const raciones = new Map((await racionesParaPlanilla(e.fecha)).map((r) => [r.id, r]));
  const desde = new Date(`${e.fecha}T00:00:00-05:00`);
  const hasta = new Date(`${e.fecha}T23:59:59-05:00`);
  const cuando = fechaDelTurno(e.fecha, franja, hoy, new Date());

  // Validar todo antes de escribir: o se guarda el turno completo o nada.
  type Entrega = { r: NonNullable<ReturnType<typeof raciones.get>>; real: number; teorico: number; nota: string | null };
  const entregas: Entrega[] = [];
  for (const f of e.filas) {
    const r = raciones.get(f.racion_id);
    if (!r) return { ok: false, error: "Una de las raciones ya no está activa. Recarga la planilla." };
    const teorico = teoricoEnFranja(r, franja);
    if (teorico === null || (r.suplemento && !suplementoAplicaEnTurno(r.creado_en, e.fecha, franja))) {
      return { ok: false, error: `${r.destino} · ${r.alimento.nombre}: no le toca este turno.` };
    }
    if (vaEnBloque(r)) return { ok: false, error: `${r.alimento.nombre} se registra por bloque, no animal por animal. Recarga la planilla.` };
    const resuelto = resolverReal(f.cantidad, teorico, r.alimento);
    if (!resuelto) return { ok: false, error: `${r.destino} · ${r.alimento.nombre}: la cantidad real no es un número.` };
    entregas.push({ r, real: resuelto.real, teorico, nota: texto(f.nota) });
  }
  for (const b of bloquesIn) {
    const n = parseCantidad(b.cantidad);
    if (!b.categoria || !b.alimento_id || n === null || n < 0) return { ok: false, error: "Escriba la cantidad real del bloque (0 si no se dio nada)." };
  }
  if (new Set(bloquesIn.map((b) => claveBloque(b.categoria, b.alimento_id))).size !== bloquesIn.length) return { ok: false, error: "Un bloque viene repetido." };

  const negativos = new Set<string>();
  const error = await prisma.$transaction(async (tx) => {
    // Un turno a la vez: dos celulares guardando el mismo turno no lo duplican.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`planilla|${e.fecha}|${franja}`}))`;

    // Lo ya registrado (con el candado puesto) se cruza por destino + alimento + turno + tipo.
    const previos = await tx.registroAlimentacion.findMany({
      where: { anulado: false, franja, alimento_id: { in: [...entregas.map((x) => x.r.alimento.id), ...bloquesIn.map((b) => b.alimento_id)] }, fecha: { gte: desde, lte: hasta } },
      select: { animal_id: true, categoria_animal_id: true, alimento_id: true, racion: { select: { tipo: true } } },
    });
    const claves = new Set(previos.map((x) => claveRegistro({ ...x, franja, suplemento: x.racion?.tipo === "suplemento" })));
    for (const { r } of entregas) {
      if (claves.has(claveRegistro({ ...r, alimento_id: r.alimento.id, franja, suplemento: r.suplemento }))) {
        return `${r.destino} · ${r.alimento.nombre} ya está registrado en este turno. Recarga la planilla.`;
      }
    }

    // Bloques (heno): las raciones PENDIENTES de la categoría en este turno; lo real total se
    // reparte en proporción a su teórico, en enteros, con el residuo a la última.
    for (const b of bloquesIn) {
      const pend = [...raciones.values()]
        .filter((r) => r.categoria === b.categoria && r.alimento.id === b.alimento_id && vaEnBloque(r) && (teoricoEnFranja(r, franja) ?? 0) > 0)
        .filter((r) => !claves.has(claveRegistro({ ...r, alimento_id: r.alimento.id, franja, suplemento: false })))
        .sort((x, y) => x.destino.localeCompare(y.destino, "es", { numeric: true }) || x.id.localeCompare(y.id));
      if (pend.length === 0) return `${b.categoria} · ya está registrado en este turno. Recarga la planilla.`;
      const al = pend[0].alimento;
      const teoricos = pend.map((r) => teoricoEnFranja(r, franja)!);
      const totalTeorico = teoricos.reduce((t, x) => t + x, 0);
      const resuelto = resolverReal(b.cantidad, totalTeorico, al);
      if (!resuelto) return `${al.nombre} · ${b.categoria}: la cantidad real no es un número.`;
      const partes = repartirProporcional(resuelto.real, teoricos);
      pend.forEach((r, i) => entregas.push({ r, real: partes[i], teorico: teoricos[i], nota: texto(b.nota) }));
    }

    for (const { r, real, teorico, nota } of entregas) {
      const estado = estadoDeEntrega(real, teorico, r.alimento);
      await registrarEntregaConKardex(tx, {
        fecha: cuando,
        racion_id: r.id,
        animal_id: r.animal_id,
        categoria_animal_id: r.categoria_animal_id,
        recinto_id: r.recinto_id,
        alimento_id: r.alimento.id,
        cantidad_planeada: teorico,
        cantidad_entregada: real,
        costo: real > 0 ? costoCOP(real, r.alimento) : 0,
        estado,
        motivo: nota ?? (estado === "omitida"
          ? (r.existencia !== null && r.existencia <= 0 ? "Sin inventario en bodega (planilla)" : "No se entregó (planilla)") : estado === "parcial" ? "Menos de lo teórico (planilla)" : null),
        empleado_id: texto(e.empleado_id),
        usuario_id: s.id,
        franja,
        motivo_extra: r.suplemento ? r.motivo_extra : null,
        ordenado_por: r.suplemento ? r.ordenado_por : null,
        observaciones: `Planilla · turno ${ETIQUETA_FRANJA[franja]}`,
        creado_por: s.id,
        motivoMovimiento: `Alimentación · turno ${ETIQUETA_FRANJA[franja]}`,
      }, { recalcular: false });
    }
    // La existencia se recalcula UNA vez por alimento, no por cada entrega.
    const alimentos = new Map(entregas.map((x) => [x.r.alimento.id, x.r.alimento.nombre]));
    for (const [id, nombre] of alimentos) {
      if ((await recalcularExistencia(tx, id, s.id)) < 0) negativos.add(nombre);
    }
    return null;
  }, { timeout: 60000 });
  if (error) return { ok: false, error };

  await registrarAuditoria({
    usuario_id: s.id, entidad: "alimentacion", entidad_id: `${e.fecha} ${franja}`, accion: "planilla",
    datos_despues: {
      filas: entregas.map((x) => ({ racion_id: x.r.id, real: x.real, teorico: x.teorico })),
      bloques: bloquesIn.map((b) => ({ categoria: b.categoria, alimento_id: b.alimento_id, cantidad: b.cantidad })),
    },
  });
  revalidatePath(RUTA);
  return {
    ok: true,
    aviso: negativos.size > 0
      ? `Quedó en negativo en bodega: ${[...negativos].join(", ")}. Registra la compra que llegó o haz un ajuste por conteo.`
      : undefined,
  };
}

// ------------------------------------------------------------ fuera de la dieta

export interface SuplementoVista {
  id: string;
  destino: string;
  alimento: string;
  /** Lo que se da por día (total para el animal o grupo), en unidad de planilla. */
  cantidadTexto: string;
  motivo: string;
  ordenado_por: string | null;
  desde: string;
  hasta: string;
  observaciones: string | null;
}

/**
 * Alimento fuera de la dieta (enfermedad, desnutrición...).
 *  · "una_vez": una entrega suelta, con su salida de kardex.
 *  · "varios_dias": un suplemento que aparece en la planilla cada turno hasta `hasta`.
 * La cantidad es el TOTAL para ese animal o grupo (por entrega, o por día en varios días).
 */
export async function registrarFueraDeDieta(e: {
  animal_id: string;
  alimento_id: string;
  cantidad: string | number;
  unidad: string;
  motivo_extra: string;
  ordenado_por?: string | null;
  nota?: string | null;
  duracion: "una_vez" | "varios_dias";
  hasta?: string | null;
  empleado_id?: string | null;
  /** Día en que se dio ("solo esta vez") o desde cuándo ("varios días"). Vacío = hoy. Puede ser un día anterior. */
  fecha?: string | null;
}): Promise<Resultado> {
  const s = await granja();
  if (!s) return { ok: false, error: SIN_PERMISO_GRANJA };

  const motivoExtra = e.motivo_extra;
  if (!esMotivoExtra(motivoExtra)) return { ok: false, error: "Elige el motivo (enfermedad, desnutrición...)." };
  if (!e.animal_id) return { ok: false, error: "Elige el animal o grupo." };
  if (!e.alimento_id) return { ok: false, error: "Elige el alimento." };
  if (e.duracion !== "una_vez" && e.duracion !== "varios_dias") return { ok: false, error: "Indica por cuánto tiempo." };

  const hoy = fechaBogota();
  const errFecha = errorFechaRegistro(e.fecha, hoy);
  if (errFecha) return { ok: false, error: errFecha };
  const dia = e.fecha || hoy;
  // Un día anterior se registra a mediodía de ese día; hoy, con la hora actual.
  const fechaDe = (d: string) => (d === hoy ? undefined : new Date(`${d}T12:00:00-05:00`));
  if (e.duracion === "varios_dias") {
    // Un suplemento de varios días es una ración (cambia lo que sale cada turno): igual que crearRacion.
    if (!tieneRol(s.rol, "supervisor")) return { ok: false, error: "Un suplemento de varios días lo crea un supervisor. «Solo esta vez» sí lo puede registrar granja." };
    if (!e.hasta || e.hasta < dia) return { ok: false, error: "La fecha «hasta» no puede ser anterior a la fecha «desde»." };
    const err = e.hasta >= hoy ? errorFechaFinSuplemento(e.hasta, hoy) : null;
    if (err) return { ok: false, error: err };
  }

  const [animal, alimento] = await Promise.all([
    prisma.animal.findUnique({ where: { id: e.animal_id } }),
    prisma.alimento.findUnique({ where: { id: e.alimento_id } }),
  ]);
  if (!animal || !animal.activo) return { ok: false, error: "Animal o grupo no encontrado." };
  if (!alimento || !alimento.activo) return { ok: false, error: "Alimento no encontrado." };

  const cantidad = parseCantidad(e.cantidad);
  if (cantidad === null || cantidad <= 0) return { ok: false, error: "La cantidad debe ser mayor a 0." };
  const unidad = unidadConsumo(alimento).unidad;
  const ordenado = texto(e.ordenado_por);
  const nota = texto(e.nota);

  if (e.duracion === "una_vez") {
    const entregada = aBase(cantidad, unidad, alimento);
    if (entregada === null || entregada <= 0) {
      return { ok: false, error: `No se puede convertir "${unidad}" para ${alimento.nombre}. Declara cuántos gramos trae un ${alimento.unidad_medida}.` };
    }
    const { saldo } = await prisma.$transaction(async (tx) =>
      registrarEntregaConKardex(tx, {
        racion_id: null,
        animal_id: animal.id,
        recinto_id: animal.recinto_id,
        alimento_id: alimento.id,
        cantidad_planeada: null,
        cantidad_entregada: entregada,
        costo: costoCOP(entregada, alimento),
        estado: "realizada",
        empleado_id: texto(e.empleado_id),
        usuario_id: s.id,
        motivo_extra: motivoExtra,
        ordenado_por: ordenado,
        observaciones: nota,
        creado_por: s.id,
        motivoMovimiento: `Fuera de dieta · ${etiquetaMotivoExtra(motivoExtra)}`,
        fecha: fechaDe(dia),
      }),
    );
    await registrarAuditoria({
      usuario_id: s.id, entidad: "alimentacion", entidad_id: alimento.id, accion: "fuera_de_dieta",
      datos_despues: { animal_id: animal.id, entregada, motivo: motivoExtra, ordenado_por: ordenado, fecha: dia },
    });
    revalidatePath(RUTA);
    return {
      ok: true,
      aviso: saldo < 0 ? `${alimento.nombre} quedó con existencia negativa. Registra la compra o haz un ajuste por conteo.` : undefined,
    };
  }

  const norm = normalizarCantidad(cantidad, unidad, alimento);
  if (!norm) return { ok: false, error: `Para usar decimales en ${alimento.nombre} hace falta declarar cuántos gramos trae un ${alimento.unidad_medida}.` };
  if (aBase(norm.cantidad, norm.unidad, alimento) === null) {
    return { ok: false, error: `No se puede convertir "${norm.unidad}" para ${alimento.nombre}.` };
  }

  // Días ya pasados (desde … ayer): se registran de una vez como entregas de cada día, porque la
  // planilla de esos días ya se cerró. De hoy en adelante va como suplemento en la planilla.
  const pasados = dia < hoy ? diasEntre(dia, e.hasta! < hoy ? e.hasta! : sumarDias(hoy, -1)) : [];
  const porDia = aBase(norm.cantidad, norm.unidad, alimento)!;
  let saldo = 0;
  if (pasados.length) {
    await prisma.$transaction(async (tx) => {
      for (const d of pasados) {
        ({ saldo } = await registrarEntregaConKardex(tx, {
          racion_id: null, animal_id: animal.id, recinto_id: animal.recinto_id, alimento_id: alimento.id,
          cantidad_planeada: null, cantidad_entregada: porDia, costo: costoCOP(porDia, alimento), estado: "realizada",
          empleado_id: texto(e.empleado_id), usuario_id: s.id, motivo_extra: motivoExtra, ordenado_por: ordenado,
          observaciones: nota, creado_por: s.id, motivoMovimiento: `Fuera de dieta · ${etiquetaMotivoExtra(motivoExtra)}`,
          fecha: new Date(`${d}T12:00:00-05:00`),
        }));
      }
    }, { timeout: 60000 });
  }
  let racionId: string | null = null;
  if (e.hasta! >= hoy) {
    const r = await prisma.racion.create({
      data: {
        animal_id: animal.id,
        alimento_id: alimento.id,
        cantidad: norm.cantidad,
        unidad: norm.unidad,
        modo: "grupal", // la cantidad es el total del día para este animal o grupo
        frecuencia: "diaria",
        observaciones: nota,
        tipo: "suplemento",
        vigente_desde: diaComoFecha(dia > hoy ? dia : hoy),
        vigente_hasta: diaComoFecha(e.hasta!),
        motivo_extra: motivoExtra,
        ordenado_por: ordenado,
        creado_por: s.id,
      },
    });
    racionId = r.id;
  }
  await registrarAuditoria({
    usuario_id: s.id, entidad: "racion", entidad_id: racionId ?? alimento.id, accion: "crear_suplemento",
    datos_despues: { animal: animal.nombre, alimento: alimento.nombre, cantidad: norm.cantidad, unidad: norm.unidad, desde: dia, hasta: e.hasta, dias_pasados_registrados: pasados, motivo: motivoExtra, ordenado_por: ordenado },
  });
  revalidatePath(RUTA);
  return {
    ok: true,
    aviso: [
      pasados.length ? `Se registraron ${pasados.length} día(s) ya pasados (${pasados.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`).join(", ")}).` : null,
      pasados.length && saldo < 0 ? `${alimento.nombre} quedó con existencia negativa.` : null,
    ].filter(Boolean).join(" ") || undefined,
  };
}

/** Suplementos que todavía rigen (o rigen más adelante). */
export async function cargarSuplementos(): Promise<SuplementoVista[]> {
  const s = await granja();
  if (!s) return [];
  const hoy = fechaBogota();
  const filas = await prisma.racion.findMany({
    where: {
      tipo: "suplemento",
      activo: true,
      OR: [{ vigente_hasta: null }, { vigente_hasta: { gte: diaComoFecha(hoy) } }],
    },
    include: { alimento: true, animal: true, categoria: true },
    orderBy: [{ vigente_hasta: "asc" }, { creado_en: "asc" }],
  });
  return filas.map((r) => {
    const cabezas = r.animal?.cantidad ?? 0;
    const diario = consumoBaseDiario({ cantidad: r.cantidad, unidad: r.unidad, modo: r.modo, frecuencia: r.frecuencia }, cabezas, r.alimento);
    return {
      id: r.id,
      destino: r.animal?.nombre ?? r.categoria?.nombre ?? "—",
      alimento: r.alimento.nombre,
      cantidadTexto: diario === null ? `${r.cantidad} ${r.unidad}` : textoPlanilla(diario, r.alimento),
      motivo: etiquetaMotivoExtra(r.motivo_extra),
      ordenado_por: r.ordenado_por,
      desde: fechaAMD(r.vigente_desde ?? r.creado_en),
      hasta: r.vigente_hasta ? fechaAMD(r.vigente_hasta) : "sin fecha fin",
      observaciones: r.observaciones,
    };
  });
}

/** "Terminar hoy": el suplemento rige hasta hoy y desde mañana deja de salir en la planilla. */
export async function terminarSuplemento(id: string): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "Necesitas rol de supervisor." };
  const r = await prisma.racion.findUnique({ where: { id } });
  if (!r || r.tipo !== "suplemento") return { ok: false, error: "Suplemento no encontrado." };
  const hoy = fechaBogota();
  if (!racionVigenteEn(r, hoy)) return { ok: false, error: "Ese suplemento ya terminó o no está activo." };
  await prisma.racion.update({
    where: { id },
    data: { vigente_hasta: diaComoFecha(hoy), actualizado_por: s.id },
  });
  await registrarAuditoria({
    usuario_id: s.id, entidad: "racion", entidad_id: id, accion: "terminar_suplemento",
    datos_antes: { vigente_hasta: r.vigente_hasta }, datos_despues: { vigente_hasta: hoy },
  });
  revalidatePath(RUTA);
  return { ok: true };
}
