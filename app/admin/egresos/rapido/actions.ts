"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { fechaBogota } from "@/lib/tiempo";
import { rubrosParaEscoger } from "@/lib/catalogos/rubros-bd";
import { validarFilas, MARCA_RAPIDO, type FilaRapida } from "@/lib/gastos/rapido";
import { registrarPagoTx, anularPagoTx } from "@/lib/cxp/pagar-bd";

export interface Resultado { ok: boolean; error?: string; errores?: { fila: number; error: string }[]; n?: number; total?: number }

const refrescar = () => ["/admin/egresos/rapido", "/admin/egresos", "/admin/gastos", "/admin/tesoreria", "/admin/tesoreria/movimientos", "/admin/resultados", "/"].forEach((r) => revalidatePath(r));

/** Guarda la planilla completa (todo o nada): cada fila es un gasto pagado de contado. */
export async function guardarGastosRapidos(cuentaId: string | null, filas: Partial<FilaRapida>[]): Promise<Resultado> {
  const s = await obtenerSesion();
  if (!s || !tieneRol(s.rol, "supervisor")) return { ok: false, error: "No autorizado." };
  const [rubros, cuentas] = await Promise.all([rubrosParaEscoger(), prisma.cuentaTesoreria.count({ where: { activo: true } })]);
  const cuenta = cuentaId ? await prisma.cuentaTesoreria.findUnique({ where: { id: cuentaId } }) : null;
  if (cuentas > 0 && !cuenta?.activo) return { ok: false, error: "Escoge la cuenta de la que salió la plata (caja general, caja menor…)." };
  const v = validarFilas(filas, fechaBogota(), new Set(rubros.map((r) => r.id)), cuenta ? cuenta.fecha_inicial.toISOString().slice(0, 10) : null);
  if (!v.ok) return { ok: false, error: "Revisa las filas marcadas.", errores: v.errores };

  // Terceros: si ya es proveedor se enlaza; si no, el nombre queda en la descripción.
  const nombres = [...new Set(v.filas.map((f) => f.tercero).filter(Boolean))];
  const provs = nombres.length ? await prisma.proveedor.findMany({ where: { nombre: { in: nombres } }, select: { id: true, nombre: true } }) : [];
  const provId = new Map(provs.map((p) => [p.nombre, p.id]));

  await prisma.$transaction(async (tx) => {
    for (const f of v.filas) {
      const pid = provId.get(f.tercero) ?? null;
      const descripcion = (!pid && f.tercero ? `${f.descripcion} · ${f.tercero}` : f.descripcion).slice(0, 250);
      const fecha = new Date(`${f.fecha}T12:00:00-05:00`);
      const g = await tx.gasto.create({
        data: {
          rubro_gasto_id: f.rubroId, proveedor_id: pid, descripcion, fecha_gasto: fecha, base_gravable: f.valor, total: f.valor,
          // Con cuenta, el pago la deja pagada (y crea el egreso en tesorería); sin cuentas, queda pagada directo.
          estado: cuenta ? "pendiente" : "pagado", pagado_en: cuenta ? null : fecha, area_id: f.areaId, soporte_archivo: MARCA_RAPIDO, creado_por: s.id,
        },
      });
      if (cuenta) await registrarPagoTx(tx, { gastoId: g.id, cuentaId: cuenta.id, fecha: f.fecha, valor: f.valor, usuarioId: s.id, saldoAntes: f.valor, proveedor: f.tercero, descripcion: f.descripcion });
    }
  }, { timeout: 60_000 });
  await registrarAuditoria({ usuario_id: s.id, entidad: "gasto", entidad_id: MARCA_RAPIDO, accion: "crear_lote", datos_despues: { n: v.filas.length, total: v.total, cuenta: cuenta?.nombre ?? null } });
  refrescar();
  return { ok: true, n: v.filas.length, total: v.total };
}

/** Anula un gasto rápido y, si salió de una cuenta, su egreso en tesorería. */
export async function anularGastoRapido(id: string, motivo: string): Promise<Resultado> {
  const s = await obtenerSesion();
  if (!s || !tieneRol(s.rol, "supervisor")) return { ok: false, error: "No autorizado." };
  if (!motivo?.trim() || motivo.trim().length < 3) return { ok: false, error: "Escribe el motivo." };
  const g = await prisma.gasto.findUnique({ where: { id }, include: { pagos: { where: { anulado: false } } } });
  if (!g || g.estado === "anulado") return { ok: false, error: "No existe o ya estaba anulado." };
  await prisma.$transaction(async (tx) => {
    for (const p of g.pagos) await anularPagoTx(tx, p.id, motivo.trim(), s.id);
    await tx.gasto.update({ where: { id }, data: { estado: "anulado", actualizado_por: s.id } });
  });
  await registrarAuditoria({ usuario_id: s.id, entidad: "gasto", entidad_id: id, accion: "anular", datos_antes: { total: g.total, descripcion: g.descripcion }, datos_despues: { motivo: motivo.trim() } });
  refrescar();
  return { ok: true };
}
