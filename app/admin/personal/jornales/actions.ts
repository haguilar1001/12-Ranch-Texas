"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { fechaBogota, fechaAMD } from "@/lib/tiempo";
import { lunesDe, diasSemana, sumarDias } from "@/lib/extras/extras";
import { validarJornal, validarJornalero, resumirSemana, UNIDADES_JORNAL, ETIQUETA_UNIDAD, type EntradaJornal, type EntradaJornalero } from "@/lib/jornales/jornales";
import { rubroJornales, beneficiariosJornales } from "@/lib/jornales/jornales-bd";
import { registrarPagoTx, anularPagoTx } from "@/lib/cxp/pagar-bd";

export interface Resultado { ok: boolean; error?: string; aviso?: string; id?: string }

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const aFecha = (f: string) => new Date(`${f}T00:00:00Z`);
const dia = (d: Date) => d.toISOString().slice(0, 10);
const refrescar = () => ["/admin/personal/jornales", "/admin/personal/jornales/jornaleros", "/admin/cxp", "/admin/egresos", "/admin/tesoreria", "/"].forEach((r) => revalidatePath(r));

async function supervisor() {
  const s = await obtenerSesion();
  return s && tieneRol(s.rol, "supervisor") ? s : null;
}
const liquidacionDe = (fecha: string) => prisma.liquidacionJornales.findFirst({ where: { desde: aFecha(lunesDe(fecha)), estado: { not: "anulada" } } });

// ------------------------------------------------------------------ Jornales

export async function registrarJornal(e: EntradaJornal): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "No autorizado." };
  const v = validarJornal(e, fechaBogota());
  if (!v.ok) return v;
  const emp = await prisma.empleado.findUnique({ where: { id: v.datos.empleado_id } });
  if (!emp?.activo) return { ok: false, error: "El jornalero no existe o está inactivo." };
  if (await liquidacionDe(v.datos.fecha)) return { ok: false, error: "Esa semana ya está cerrada. Anula la liquidación para agregar jornales." };
  const repetido = await prisma.jornal.findFirst({ where: { anulado: false, fecha: aFecha(v.datos.fecha), empleado_id: emp.id } });
  const j = await prisma.jornal.create({ data: { ...v.datos, fecha: aFecha(v.datos.fecha), creado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "jornal", entidad_id: j.id, accion: "crear", datos_despues: { ...v.datos, jornalero: emp.nombre } });
  refrescar();
  return { ok: true, aviso: repetido ? `Ojo: ${emp.nombre} ya tenía un jornal ese día.` : undefined };
}

// ------------------------------------------------------------------ Jornaleros

/**
 * Registra o corrige un jornalero: cédula obligatoria y datos de banco para el archivo de pago.
 * Si ya hay alguien con esa cédula (p. ej. un extra), se usa esa misma persona y se completan sus datos.
 */
export async function guardarJornalero(id: string | null, e: EntradaJornalero & { activo?: boolean }): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "No autorizado." };
  const v = validarJornalero(e);
  if (!v.ok) return v;
  const conCedula = await prisma.empleado.findFirst({ where: { documento: v.datos.documento, ...(id ? { id: { not: id } } : {}) } });
  if (id) {
    if (conCedula) return { ok: false, error: `La cédula ${v.datos.documento} ya es de ${conCedula.nombre}.` };
    const antes = await prisma.empleado.findUnique({ where: { id } });
    if (!antes) return { ok: false, error: "Jornalero no encontrado." };
    await prisma.empleado.update({ where: { id }, data: { ...v.datos, activo: e.activo ?? antes.activo, actualizado_por: s.id } });
    await registrarAuditoria({ usuario_id: s.id, entidad: "empleado", entidad_id: id, accion: "editar", datos_antes: { nombre: antes.nombre, documento: antes.documento, banco: antes.banco_codigo, cuenta: antes.numero_cuenta }, datos_despues: { ...v.datos } });
    refrescar();
    return { ok: true, id };
  }
  if (conCedula) {
    // La misma persona ya existe (extra o fijo): se completan los datos de banco que le falten.
    await prisma.empleado.update({
      where: { id: conCedula.id },
      data: {
        banco_codigo: conCedula.banco_codigo ?? v.datos.banco_codigo, numero_cuenta: conCedula.numero_cuenta ?? v.datos.numero_cuenta,
        tipo_transaccion: conCedula.tipo_transaccion ?? v.datos.tipo_transaccion, telefono: conCedula.telefono ?? v.datos.telefono, pago_efectivo: v.datos.pago_efectivo, activo: true, actualizado_por: s.id,
      },
    });
    refrescar();
    return { ok: true, id: conCedula.id, aviso: `Con esa cédula ya estaba registrado ${conCedula.nombre}: se usa ese registro.` };
  }
  const n = await prisma.empleado.create({ data: { ...v.datos, tipo_documento: "CC", vinculo: "jornal", creado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "empleado", entidad_id: n.id, accion: "crear", datos_despues: { ...v.datos, vinculo: "jornal" } });
  refrescar();
  return { ok: true, id: n.id };
}

export async function anularJornal(id: string, motivo: string): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "No autorizado." };
  if (!motivo?.trim() || motivo.trim().length < 3) return { ok: false, error: "Escribe el motivo." };
  const j = await prisma.jornal.findUnique({ where: { id } });
  if (!j || j.anulado) return { ok: false, error: "No existe o ya estaba anulado." };
  if (j.liquidacion_id) return { ok: false, error: "Ese jornal ya está en una semana cerrada. Anula la liquidación primero." };
  const m = motivo.trim().toUpperCase();
  await prisma.jornal.update({ where: { id }, data: { anulado: true, motivo_anulacion: m, anulado_por: s.id, anulado_en: new Date(), actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "jornal", entidad_id: id, accion: "anular", datos_antes: { empleado_id: j.empleado_id, fecha: dia(j.fecha), valor: j.valor }, datos_despues: { motivo: m } });
  refrescar();
  return { ok: true };
}

// ------------------------------------------------------------------ Semana

/** Cierra la semana: guarda la liquidación, marca los jornales y crea el gasto por pagar (uno por unidad). */
export async function cerrarSemanaJornales(lunes: string): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "No autorizado." };
  if (!FECHA.test(lunes) || lunesDe(lunes) !== lunes) return { ok: false, error: "Semana inválida." };
  const domingo = sumarDias(lunes, 6);
  if (domingo > fechaBogota()) return { ok: false, error: "La semana se cierra cuando termina (el domingo)." };
  if (await liquidacionDe(lunes)) return { ok: false, error: "Esa semana ya está cerrada." };
  const js = await prisma.jornal.findMany({ where: { anulado: false, liquidacion_id: null, fecha: { gte: aFecha(lunes), lte: aFecha(domingo) } }, include: { empleado: { select: { nombre: true, documento: true } } } });
  if (!js.length) return { ok: false, error: "No hay jornales en esa semana." };
  const res = resumirSemana(js.map((j) => ({ empleadoId: j.empleado_id, nombre: j.empleado.nombre, documento: j.empleado.documento, fecha: dia(j.fecha), valor: j.valor, unidad: j.unidad })), diasSemana(lunes));

  const liq = await prisma.$transaction(async (tx) => {
    const l = await tx.liquidacionJornales.create({
      data: { desde: aFecha(lunes), hasta: aFecha(domingo), total: res.total, personas: res.filas.length, jornales: res.jornales, creado_por: s.id },
    });
    await tx.jornal.updateMany({ where: { id: { in: js.map((j) => j.id) } }, data: { liquidacion_id: l.id } });
    for (const u of UNIDADES_JORNAL) {
      const deU = js.filter((j) => j.unidad === u);
      const total = deU.reduce((t, j) => t + j.valor, 0);
      if (!total) continue;
      const personas = new Set(deU.map((j) => j.empleado_id)).size;
      await tx.gasto.create({
        data: {
          rubro_gasto_id: await rubroJornales(tx, u, s.id),
          descripcion: `JORNALES ${ETIQUETA_UNIDAD[u].toUpperCase()} SEMANA ${lunes} A ${domingo} · ${personas} PERSONAS · ${deU.length} JORNALES`,
          fecha_gasto: new Date(`${domingo}T12:00:00-05:00`), base_gravable: total, total, estado: "pendiente",
          fecha_vencimiento: aFecha(sumarDias(domingo, 2)), liquidacion_jornales_id: l.id, creado_por: s.id,
        },
      });
    }
    return l;
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "liquidacion_jornales", entidad_id: liq.id, accion: "cerrar", datos_despues: { semana: lunes, total: res.total, personas: liq.personas, jornales: res.jornales } });
  refrescar();
  return { ok: true };
}

/** Paga la semana desde una cuenta de tesorería (Caja general, Caja menor…): la liquidación queda pagada. */
export async function pagarSemanaJornales(liquidacionId: string, cuentaId: string, fecha: string): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "No autorizado." };
  if (!FECHA.test(fecha) || fecha > fechaBogota()) return { ok: false, error: "Fecha de pago inválida." };
  const [l, c] = await Promise.all([
    prisma.liquidacionJornales.findUnique({ where: { id: liquidacionId }, include: { gastos: { where: { estado: { not: "anulado" } }, include: { pagos: { where: { anulado: false } } } } } }),
    prisma.cuentaTesoreria.findUnique({ where: { id: cuentaId } }),
  ]);
  if (!l || l.estado !== "cerrada") return { ok: false, error: "La semana no está pendiente de pago." };
  if (!c?.activo) return { ok: false, error: "Escoge una cuenta activa." };
  if (fecha < dia(c.fecha_inicial)) return { ok: false, error: `La cuenta ${c.nombre} lleva saldo desde el ${fechaAMD(dia(c.fecha_inicial))}.` };
  // A los de banco les tiene que dar el archivo de Bancolombia; a los de efectivo, la cédula.
  const sinDatos = (await beneficiariosJornales(l.id)).filter((b) => b.faltan.length);
  if (sinDatos.length) return { ok: false, error: `Faltan datos para pagar: ${sinDatos.map((b) => `${b.nombre} (${b.faltan.join(", ")})`).join("; ")}. Complétalos en Jornaleros.` };
  await prisma.$transaction(async (tx) => {
    for (const g of l.gastos) {
      const saldo = g.total - g.pagos.reduce((t, p) => t + p.valor, 0);
      if (saldo > 0) await registrarPagoTx(tx, { gastoId: g.id, cuentaId: c.id, fecha, valor: saldo, usuarioId: s.id, saldoAntes: saldo, proveedor: "JORNALES", descripcion: g.descripcion });
    }
    await tx.liquidacionJornales.update({ where: { id: l.id }, data: { estado: "pagada", pagada_en: aFecha(fecha), actualizado_por: s.id } });
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "liquidacion_jornales", entidad_id: l.id, accion: "pagar", datos_despues: { cuenta: c.nombre, fecha, total: l.total } });
  refrescar();
  return { ok: true };
}

/** Anula una liquidación: libera los jornales para corregirlos, anula los gastos y, si estaba pagada, los pagos. */
export async function anularSemanaJornales(id: string, motivo: string): Promise<Resultado> {
  const s = await supervisor();
  if (!s) return { ok: false, error: "No autorizado." };
  if (!motivo?.trim() || motivo.trim().length < 3) return { ok: false, error: "Escribe el motivo." };
  const l = await prisma.liquidacionJornales.findUnique({ where: { id }, include: { gastos: { include: { pagos: { where: { anulado: false } } } } } });
  if (!l || l.estado === "anulada") return { ok: false, error: "No existe o ya estaba anulada." };
  const m = motivo.trim().toUpperCase();
  await prisma.$transaction(async (tx) => {
    for (const g of l.gastos) {
      for (const p of g.pagos) await anularPagoTx(tx, p.id, m, s.id);
      await tx.gasto.update({ where: { id: g.id }, data: { estado: "anulado", actualizado_por: s.id } });
    }
    await tx.jornal.updateMany({ where: { liquidacion_id: id }, data: { liquidacion_id: null } });
    await tx.liquidacionJornales.update({ where: { id }, data: { estado: "anulada", motivo_anulacion: m, anulado_por: s.id, anulado_en: new Date(), actualizado_por: s.id } });
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "liquidacion_jornales", entidad_id: id, accion: "anular", datos_antes: { estado: l.estado, total: l.total }, datos_despues: { motivo: m } });
  refrescar();
  return { ok: true };
}
