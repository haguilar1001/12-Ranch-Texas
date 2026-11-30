"use server";

import { revalidatePath } from "next/cache";
import type { Rol } from "@prisma/client";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { limpiarOpciones, nivelEfectivo } from "@/lib/perfiles";

interface Resultado { ok: boolean; error?: string; id?: string }
export interface EntradaPerfil { nombre: string; descripcion: string; nivel: string; opciones: string[] }

const OPCIONES_ADMIN = ["/admin/usuarios", "/admin/usuarios/perfiles"];

async function admin() {
  const s = await obtenerSesion();
  return s && tieneRol(s.rol, "administrador") ? s : null;
}

function validar(e: EntradaPerfil): { error: string } | { nombre: string; descripcion: string | null; nivel: Rol; opciones: string[] } {
  const nombre = e.nombre?.trim();
  if (!nombre) return { error: "El perfil necesita un nombre." };
  const opciones = limpiarOpciones(e.opciones ?? []);
  return { nombre, descripcion: e.descripcion?.trim() || null, nivel: nivelEfectivo(e.nivel, opciones) as Rol, opciones };
}

/** ¿Queda al menos un usuario activo que pueda administrar usuarios y perfiles? */
async function quedaAdministrador(perfilId: string, nuevo: { nivel: string; opciones: string[]; activo: boolean }): Promise<boolean> {
  const us = await prisma.usuario.findMany({ where: { activo: true }, select: { rol: true, perfil_id: true, perfil: { select: { nivel: true, opciones: true, activo: true } } } });
  return us.some((u) => {
    if (u.perfil_id === perfilId) return nuevo.activo && nuevo.nivel === "administrador" && OPCIONES_ADMIN.every((h) => nuevo.opciones.includes(h));
    if (!u.perfil) return u.rol === "administrador";
    return u.perfil.nivel === "administrador" && OPCIONES_ADMIN.every((h) => u.perfil!.opciones.includes(h));
  });
}

export async function crearPerfil(e: EntradaPerfil): Promise<Resultado> {
  const s = await admin();
  if (!s) return { ok: false, error: "Solo un administrador puede gestionar perfiles." };
  const v = validar(e);
  if ("error" in v) return { ok: false, error: v.error };
  if (await prisma.perfil.findFirst({ where: { nombre: { equals: v.nombre, mode: "insensitive" } } })) return { ok: false, error: "Ya existe un perfil con ese nombre." };
  const p = await prisma.perfil.create({ data: { ...v, creado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "perfil", entidad_id: p.id, accion: "crear", datos_despues: v });
  revalidatePath("/admin/usuarios/perfiles");
  return { ok: true, id: p.id };
}

export async function guardarPerfil(id: string, e: EntradaPerfil): Promise<Resultado> {
  const s = await admin();
  if (!s) return { ok: false, error: "Solo un administrador puede gestionar perfiles." };
  const v = validar(e);
  if ("error" in v) return { ok: false, error: v.error };
  const p = await prisma.perfil.findUnique({ where: { id } });
  if (!p) return { ok: false, error: "Perfil no encontrado." };
  if (await prisma.perfil.findFirst({ where: { nombre: { equals: v.nombre, mode: "insensitive" }, id: { not: id } } })) return { ok: false, error: "Ya existe otro perfil con ese nombre." };
  if (!(await quedaAdministrador(id, { ...v, activo: p.activo }))) {
    return { ok: false, error: "Así nadie podría entrar a Usuarios y Perfiles: debe quedar al menos un usuario activo con nivel Administrador y esas dos opciones marcadas." };
  }
  await prisma.$transaction(async (tx) => {
    await tx.perfil.update({ where: { id }, data: { ...v, actualizado_por: s.id } });
    // El nivel del perfil es el de sus usuarios: aplica de una vez.
    if (v.nivel !== p.nivel) await tx.usuario.updateMany({ where: { perfil_id: id }, data: { rol: v.nivel, actualizado_por: s.id } });
  });
  await registrarAuditoria({
    usuario_id: s.id, entidad: "perfil", entidad_id: id, accion: "editar",
    datos_antes: { nombre: p.nombre, descripcion: p.descripcion, nivel: p.nivel, opciones: p.opciones }, datos_despues: v,
  });
  revalidatePath("/admin/usuarios/perfiles");
  revalidatePath("/admin/usuarios");
  return { ok: true };
}

export async function cambiarEstadoPerfil(id: string, activo: boolean): Promise<Resultado> {
  const s = await admin();
  if (!s) return { ok: false, error: "Solo un administrador puede gestionar perfiles." };
  const p = await prisma.perfil.findUnique({ where: { id }, include: { _count: { select: { usuarios: { where: { activo: true } } } } } });
  if (!p) return { ok: false, error: "Perfil no encontrado." };
  if (!activo && p._count.usuarios > 0) return { ok: false, error: `Tiene ${p._count.usuarios} usuario(s) activo(s). Pásalos a otro perfil antes de desactivarlo.` };
  await prisma.perfil.update({ where: { id }, data: { activo, actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "perfil", entidad_id: id, accion: activo ? "activar" : "desactivar" });
  revalidatePath("/admin/usuarios/perfiles");
  return { ok: true };
}
