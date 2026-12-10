"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { fechaBogota, fechaAMD } from "@/lib/tiempo";
import { valorJornada, lunesDe, diasSemana, liquidar, sumarDias } from "@/lib/extras/extras";
import { tarifasPorCargo, parametrosExtras, rubroPersonalExtra, aFecha, dia, CLAVES_EXTRAS, type ClaveExtras } from "@/lib/extras/extras-bd";
import { registrarPagoTx, anularPagoTx } from "@/lib/cxp/pagar-bd";

export interface Resultado { ok: boolean; error?: string; n?: number; aviso?: string }

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const refrescar = () => ["/admin/personal/extras", "/admin/personal/extras/jornadas", "/admin/personal/extras/trabajadores", "/admin/cxp", "/admin/egresos", "/admin/tesoreria", "/"].forEach((r) => revalidatePath(r));

async function sesion(rol: "supervisor" | "administrador") {
  const s = await obtenerSesion();
  return s && tieneRol(s.rol, rol) ? s : null;
}

async function semanaCerrada(fecha: string) {
  return prisma.liquidacionExtras.findFirst({ where: { desde: aFecha(lunesDe(fecha)), estado: { not: "anulada" } } });
}

// ------------------------------------------------------------------ Jornadas

export interface EntradaJornada { fecha: string; empleadoId: string; cargoId: string; areaId?: string | null; observacion?: string; permitirDoble?: boolean }

/** Registra que una persona trabajó un día en un cargo. El valor sale de la tarifa vigente ese día. */
export async function registrarJornada(e: EntradaJornada): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  if (!FECHA.test(e.fecha ?? "") || e.fecha > fechaBogota()) return { ok: false, error: "Fecha inválida (no puede ser futura)." };
  if (await semanaCerrada(e.fecha)) return { ok: false, error: "Esa semana ya está liquidada. Para corregirla, anula la liquidación." };
  const [emp, cargo, tarifas] = await Promise.all([
    prisma.empleado.findUnique({ where: { id: e.empleadoId } }),
    prisma.cargoExtra.findUnique({ where: { id: e.cargoId } }),
    tarifasPorCargo(),
  ]);
  if (!emp?.activo || emp.vinculo !== "extra") return { ok: false, error: "La persona no existe o no está activa como extra." };
  if (!cargo?.activo) return { ok: false, error: "Escoge un cargo activo." };
  const v = valorJornada(tarifas.get(cargo.id) ?? [], e.fecha);
  if (!v) return { ok: false, error: `El cargo ${cargo.nombre} no tiene tarifa vigente el ${fechaAMD(e.fecha)}.` };
  if (!e.permitirDoble) {
    const ya = await prisma.jornadaExtra.findFirst({ where: { empleado_id: emp.id, fecha: aFecha(e.fecha), anulado: false } });
    if (ya) return { ok: false, error: `${emp.nombre} ya tiene jornada ese día. Si fue doble jornada, márcalo como doble.` };
  }
  const j = await prisma.jornadaExtra.create({
    data: {
      fecha: aFecha(e.fecha), empleado_id: emp.id, cargo_extra_id: cargo.id, area_id: e.areaId || emp.area_id, tipo_dia: v.tipo, valor: v.valor,
      observacion: e.observacion?.trim() || null, creado_por: s.id,
    },
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "jornada_extra", entidad_id: j.id, accion: "crear", datos_despues: { fecha: e.fecha, persona: emp.nombre, cargo: cargo.nombre, valor: v.valor } });
  refrescar();
  return { ok: true };
}

/** Copia a `destino` las jornadas de otro día (mismas personas y cargos), sin repetir a quien ya está. */
export async function copiarDia(origen: string, destino: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  if (!FECHA.test(origen) || !FECHA.test(destino) || destino > fechaBogota()) return { ok: false, error: "Fechas inválidas." };
  if (await semanaCerrada(destino)) return { ok: false, error: "La semana de destino ya está liquidada." };
  const [fuente, ya, tarifas] = await Promise.all([
    prisma.jornadaExtra.findMany({ where: { fecha: aFecha(origen), anulado: false }, include: { empleado: { select: { activo: true, vinculo: true } }, cargo: { select: { activo: true } } } }),
    prisma.jornadaExtra.findMany({ where: { fecha: aFecha(destino), anulado: false }, select: { empleado_id: true } }),
    tarifasPorCargo(),
  ]);
  const yaIds = new Set(ya.map((x) => x.empleado_id));
  const vistos = new Set<string>();
  const datos = [];
  for (const j of fuente) {
    if (yaIds.has(j.empleado_id) || vistos.has(j.empleado_id) || !j.empleado.activo || j.empleado.vinculo !== "extra" || !j.cargo.activo) continue;
    const v = valorJornada(tarifas.get(j.cargo_extra_id) ?? [], destino);
    if (!v) continue;
    vistos.add(j.empleado_id);
    datos.push({ fecha: aFecha(destino), empleado_id: j.empleado_id, cargo_extra_id: j.cargo_extra_id, area_id: j.area_id, tipo_dia: v.tipo, valor: v.valor, creado_por: s.id });
  }
  if (!datos.length) return { ok: false, error: "No había nada nuevo para copiar." };
  await prisma.jornadaExtra.createMany({ data: datos });
  await registrarAuditoria({ usuario_id: s.id, entidad: "jornada_extra", entidad_id: destino, accion: "copiar_dia", datos_despues: { origen, destino, n: datos.length } });
  refrescar();
  return { ok: true, n: datos.length };
}

export async function anularJornada(id: string, motivo: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  if (!motivo?.trim() || motivo.trim().length < 3) return { ok: false, error: "Escribe el motivo." };
  const j = await prisma.jornadaExtra.findUnique({ where: { id }, include: { empleado: { select: { nombre: true } } } });
  if (!j || j.anulado) return { ok: false, error: "No existe o ya estaba anulada." };
  if (j.liquidacion_id) return { ok: false, error: "Esa jornada ya se liquidó. Para corregirla, anula la liquidación de la semana." };
  await prisma.jornadaExtra.update({ where: { id }, data: { anulado: true, motivo_anulacion: motivo.trim().toUpperCase(), anulado_por: s.id, anulado_en: new Date(), actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "jornada_extra", entidad_id: id, accion: "anular", datos_antes: { fecha: dia(j.fecha), persona: j.empleado.nombre, valor: j.valor }, datos_despues: { motivo: motivo.trim() } });
  refrescar();
  return { ok: true };
}

// ------------------------------------------------------------------ Liquidación semanal

/** Cierra la semana: guarda la liquidación, marca las jornadas y crea el gasto (por pagar). */
export async function cerrarSemana(lunes: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  if (!FECHA.test(lunes) || lunesDe(lunes) !== lunes) return { ok: false, error: "Semana inválida." };
  const domingo = sumarDias(lunes, 6);
  if (await semanaCerrada(lunes)) return { ok: false, error: "Esa semana ya está liquidada." };
  const js = await prisma.jornadaExtra.findMany({ where: { anulado: false, liquidacion_id: null, fecha: { gte: aFecha(lunes), lte: aFecha(domingo) } }, include: { empleado: { select: { nombre: true } }, cargo: { select: { nombre: true } }, area: { select: { nombre: true } } } });
  if (!js.length) return { ok: false, error: "No hay jornadas en esa semana." };
  const calc = liquidar(js.map((j) => ({ empleadoId: j.empleado_id, nombre: j.empleado.nombre, fecha: dia(j.fecha), valor: j.valor, cargo: j.cargo.nombre, area: j.area?.nombre ?? null })), diasSemana(lunes));
  if (calc.total <= 0) return { ok: false, error: "La semana suma $0." };

  const liq = await prisma.$transaction(async (tx) => {
    const p = await parametrosExtras(tx);
    const numeroP3 = Number(p.extras_consecutivo_p3) || null;
    const personasConValor = calc.filas.filter((f) => f.total > 0).length;
    const l = await tx.liquidacionExtras.create({
      data: { desde: aFecha(lunes), hasta: aFecha(domingo), total: calc.total, personas: personasConValor, jornadas: calc.jornadas, numero_p3: numeroP3, creado_por: s.id },
    });
    await tx.jornadaExtra.updateMany({ where: { id: { in: js.map((j) => j.id) } }, data: { liquidacion_id: l.id } });
    await tx.gasto.create({
      data: {
        rubro_gasto_id: await rubroPersonalExtra(tx, s.id), descripcion: `EXTRAS SEMANA ${lunes} A ${domingo} · ${personasConValor} PERSONAS · ${calc.jornadas} JORNADAS`,
        fecha_gasto: new Date(`${domingo}T12:00:00-05:00`), base_gravable: calc.total, total: calc.total, estado: "pendiente",
        fecha_vencimiento: aFecha(sumarDias(domingo, 2)), numero_factura: numeroP3 ? `P-3 ${numeroP3}` : null, liquidacion_extras_id: l.id, creado_por: s.id,
      },
    });
    // Un documento P-3 por persona: el siguiente consecutivo queda después de este lote.
    if (numeroP3) await tx.parametro.update({ where: { clave: "extras_consecutivo_p3" }, data: { valor: String(numeroP3 + personasConValor), actualizado_por: s.id } });
    return l;
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "liquidacion_extras", entidad_id: liq.id, accion: "cerrar", datos_despues: { semana: lunes, total: calc.total, personas: liq.personas, jornadas: calc.jornadas } });
  refrescar();
  return { ok: true };
}

/** Paga la semana desde una cuenta de tesorería: egreso por el total y la liquidación queda pagada. */
export async function pagarSemana(liquidacionId: string, cuentaId: string, fecha: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  if (!FECHA.test(fecha) || fecha > fechaBogota()) return { ok: false, error: "Fecha de pago inválida." };
  const [l, c] = await Promise.all([
    prisma.liquidacionExtras.findUnique({ where: { id: liquidacionId }, include: { gastos: { include: { pagos: true } } } }),
    prisma.cuentaTesoreria.findUnique({ where: { id: cuentaId } }),
  ]);
  if (!l || l.estado !== "cerrada") return { ok: false, error: "La liquidación no está pendiente de pago." };
  if (!c?.activo) return { ok: false, error: "Escoge una cuenta activa." };
  if (fecha < dia(c.fecha_inicial)) return { ok: false, error: `La cuenta ${c.nombre} lleva saldo desde el ${fechaAMD(dia(c.fecha_inicial))}.` };
  const g = l.gastos[0];
  if (!g) return { ok: false, error: "La liquidación no tiene gasto." };
  const pagado = g.pagos.filter((p) => !p.anulado).reduce((t, p) => t + p.valor, 0);
  const saldo = g.total - pagado;
  await prisma.$transaction(async (tx) => {
    const p = await parametrosExtras(tx);
    const numeroL15 = Number(p.extras_consecutivo_l15) || null;
    if (saldo > 0) {
      await registrarPagoTx(tx, { gastoId: g.id, cuentaId: c.id, fecha, valor: saldo, usuarioId: s.id, saldoAntes: saldo, proveedor: "EXTRAS", descripcion: `EXTRAS SEMANA ${dia(l.desde)}`, numero: l.numero_p3 ? `P-3 ${l.numero_p3}` : null });
    }
    await tx.liquidacionExtras.update({ where: { id: l.id }, data: { estado: "pagada", pagada_en: aFecha(fecha), numero_l15: numeroL15, actualizado_por: s.id } });
    if (numeroL15) await tx.parametro.update({ where: { clave: "extras_consecutivo_l15" }, data: { valor: String(numeroL15 + 1), actualizado_por: s.id } });
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "liquidacion_extras", entidad_id: l.id, accion: "pagar", datos_despues: { cuenta: c.nombre, fecha, valor: saldo } });
  refrescar();
  return { ok: true };
}

/** Anula una liquidación: libera las jornadas para corregirlas, anula el gasto y, si estaba pagada, el pago. */
export async function anularLiquidacion(id: string, motivo: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  if (!motivo?.trim() || motivo.trim().length < 3) return { ok: false, error: "Escribe el motivo." };
  const l = await prisma.liquidacionExtras.findUnique({ where: { id }, include: { gastos: { include: { pagos: { where: { anulado: false } } } } } });
  if (!l || l.estado === "anulada") return { ok: false, error: "No existe o ya estaba anulada." };
  const m = motivo.trim().toUpperCase();
  await prisma.$transaction(async (tx) => {
    for (const g of l.gastos) {
      for (const p of g.pagos) await anularPagoTx(tx, p.id, m, s.id);
      await tx.gasto.update({ where: { id: g.id }, data: { estado: "anulado", actualizado_por: s.id } });
    }
    await tx.jornadaExtra.updateMany({ where: { liquidacion_id: id }, data: { liquidacion_id: null } });
    await tx.liquidacionExtras.update({ where: { id }, data: { estado: "anulada", motivo_anulacion: m, anulado_por: s.id, anulado_en: new Date(), actualizado_por: s.id } });
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "liquidacion_extras", entidad_id: id, accion: "anular", datos_antes: { estado: l.estado, total: l.total }, datos_despues: { motivo: m } });
  refrescar();
  return { ok: true, aviso: l.numero_p3 ? `Los consecutivos contables usados (P-3 ${l.numero_p3}) no se reutilizan.` : undefined };
}

// ------------------------------------------------------------------ Trabajadores

export interface EntradaTrabajador {
  nombre: string; tipoDocumento?: string; documento?: string; telefono?: string; municipio?: string; direccion?: string;
  areaId?: string | null; cargoExtraId?: string | null; bancoCodigo?: number | null; numeroCuenta?: string; tipoTransaccion?: number | null;
  cuentaTitular?: string; cuentaTitularDocumento?: string; observaciones?: string; activo?: boolean;
}

export async function guardarTrabajador(id: string | null, e: EntradaTrabajador): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const nombre = e.nombre?.trim().toUpperCase();
  if (!nombre || nombre.length < 5) return { ok: false, error: "Escribe el nombre completo." };
  const documento = e.documento?.replace(/\D/g, "") || null;
  if (documento) {
    const otro = await prisma.empleado.findFirst({ where: { documento, ...(id ? { id: { not: id } } : {}) } });
    if (otro) return { ok: false, error: `La cédula ${documento} ya es de ${otro.nombre}.` };
  }
  const cuenta = e.numeroCuenta?.replace(/\s/g, "") || null;
  if (cuenta && !/^\d+$/.test(cuenta)) return { ok: false, error: "La cuenta debe tener solo números." };
  const data = {
    nombre, tipo_documento: e.tipoDocumento || "CC", documento, telefono: e.telefono?.trim() || null, municipio: e.municipio?.trim() || null,
    direccion: e.direccion?.trim() || null, area_id: e.areaId || null, cargo_extra_id: e.cargoExtraId || null, banco_codigo: e.bancoCodigo || null,
    numero_cuenta: cuenta, tipo_transaccion: e.tipoTransaccion || 37, cuenta_titular: e.cuentaTitular?.trim() || null,
    cuenta_titular_documento: e.cuentaTitularDocumento?.replace(/\D/g, "") || null, observaciones: e.observaciones?.trim() || null,
    activo: e.activo ?? true, estado: (e.activo ?? true) ? ("activo" as const) : ("inactivo" as const),
  };
  if (id) {
    const antes = await prisma.empleado.findUnique({ where: { id } });
    if (!antes) return { ok: false, error: "No existe." };
    await prisma.empleado.update({ where: { id }, data: { ...data, actualizado_por: s.id } });
    await registrarAuditoria({ usuario_id: s.id, entidad: "empleado", entidad_id: id, accion: "editar", datos_antes: { nombre: antes.nombre, cuenta: antes.numero_cuenta, banco: antes.banco_codigo }, datos_despues: { nombre, cuenta, banco: data.banco_codigo } });
  } else {
    const n = await prisma.empleado.create({ data: { ...data, vinculo: "extra", creado_por: s.id } });
    await registrarAuditoria({ usuario_id: s.id, entidad: "empleado", entidad_id: n.id, accion: "crear", datos_despues: { nombre, vinculo: "extra" } });
  }
  refrescar();
  return { ok: true };
}

// ------------------------------------------------------------------ Cargos, tarifas y parámetros (administrador)

export async function guardarTarifa(cargoId: string | null, nombre: string, ordinario: number, domingoFestivo: number, vigenteDesde: string): Promise<Resultado> {
  const s = await sesion("administrador");
  if (!s) return { ok: false, error: "Solo administradores cambian tarifas." };
  if (![ordinario, domingoFestivo].every((v) => Number.isInteger(v) && v >= 0 && v <= 2_000_000)) return { ok: false, error: "Valores inválidos." };
  if (!FECHA.test(vigenteDesde)) return { ok: false, error: "Fecha de vigencia inválida." };
  let id = cargoId;
  if (!id) {
    const n = nombre?.trim().toUpperCase();
    if (!n || n.length < 3) return { ok: false, error: "Escribe el nombre del cargo." };
    if (await prisma.cargoExtra.findUnique({ where: { nombre: n } })) return { ok: false, error: "Ese cargo ya existe." };
    id = (await prisma.cargoExtra.create({ data: { nombre: n, orden: 50, creado_por: s.id } })).id;
  }
  // Las jornadas ya liquidadas no cambian; las abiertas desde esa fecha se recalculan.
  await prisma.tarifaCargoExtra.upsert({
    where: { cargo_extra_id_vigente_desde: { cargo_extra_id: id, vigente_desde: aFecha(vigenteDesde) } },
    create: { cargo_extra_id: id, ordinario, domingo_festivo: domingoFestivo, vigente_desde: aFecha(vigenteDesde), creado_por: s.id },
    update: { ordinario, domingo_festivo: domingoFestivo, actualizado_por: s.id },
  });
  const tarifas = (await tarifasPorCargo()).get(id) ?? [];
  const abiertas = await prisma.jornadaExtra.findMany({ where: { cargo_extra_id: id, anulado: false, liquidacion_id: null, fecha: { gte: aFecha(vigenteDesde) } } });
  for (const j of abiertas) {
    const v = valorJornada(tarifas, dia(j.fecha));
    if (v && v.valor !== j.valor) await prisma.jornadaExtra.update({ where: { id: j.id }, data: { valor: v.valor, tipo_dia: v.tipo, actualizado_por: s.id } });
  }
  await registrarAuditoria({ usuario_id: s.id, entidad: "tarifa_cargo_extra", entidad_id: id, accion: "guardar", datos_despues: { ordinario, domingoFestivo, vigenteDesde, recalculadas: abiertas.length } });
  refrescar();
  return { ok: true, n: abiertas.length };
}

export async function activarCargo(id: string, activo: boolean): Promise<Resultado> {
  const s = await sesion("administrador");
  if (!s) return { ok: false, error: "No autorizado." };
  await prisma.cargoExtra.update({ where: { id }, data: { activo, actualizado_por: s.id } });
  refrescar();
  return { ok: true };
}

export async function guardarParametrosExtras(valores: Partial<Record<ClaveExtras, string>>): Promise<Resultado> {
  const s = await sesion("administrador");
  if (!s) return { ok: false, error: "Solo administradores." };
  for (const [k, v] of Object.entries(valores)) {
    if (!CLAVES_EXTRAS.includes(k as ClaveExtras)) continue;
    const valor = String(v ?? "").trim();
    if (/consecutivo/.test(k) && !/^\d+$/.test(valor)) return { ok: false, error: "Los consecutivos deben ser números." };
    await prisma.parametro.upsert({ where: { clave: k }, create: { clave: k, valor, creado_por: s.id }, update: { valor, actualizado_por: s.id } });
  }
  await registrarAuditoria({ usuario_id: s.id, entidad: "parametro", entidad_id: "extras", accion: "editar", datos_despues: valores });
  refrescar();
  return { ok: true };
}

export async function guardarCentroCosto(areaId: string, centro: number | null): Promise<Resultado> {
  const s = await sesion("administrador");
  if (!s) return { ok: false, error: "No autorizado." };
  await prisma.areaTrabajo.update({ where: { id: areaId }, data: { centro_costo: centro, actualizado_por: s.id } });
  refrescar();
  return { ok: true };
}
