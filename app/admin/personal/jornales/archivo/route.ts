import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { respuestaXlsx } from "@/lib/reportes/xlsx";
import { filasPab, BANCOS } from "@/lib/extras/extras";
import { parametrosExtras } from "@/lib/extras/extras-bd";
import { beneficiariosJornales, dia } from "@/lib/jornales/jornales-bd";
import { ETIQUETA_UNIDAD, TIPOS_CUENTA, type UnidadJornal } from "@/lib/jornales/jornales";
import { registrarAuditoria } from "@/lib/audit";

// Archivos de una semana de jornales: pago Bancolombia (PAB, mismos datos del pagador que Extras) y detalle.
export async function GET(req: Request) {
  const s = await obtenerSesion();
  if (!s || !tieneRol(s.rol, "supervisor")) return new Response("No autorizado", { status: 401 });
  const u = new URL(req.url);
  const tipo = u.searchParams.get("tipo") ?? "";
  const l = await prisma.liquidacionJornales.findUnique({ where: { id: u.searchParams.get("liq") ?? "" } });
  if (!l || l.estado === "anulada") return new Response("Liquidación no encontrada", { status: 404 });
  const bs = await beneficiariosJornales(l.id);
  const desde = dia(l.desde), hasta = dia(l.hasta);
  const sufijo = `${desde}_${hasta}`;
  await registrarAuditoria({ usuario_id: s.id, entidad: "liquidacion_jornales", entidad_id: l.id, accion: `descargar_${tipo}` });

  if (tipo === "pab") {
    const p = await parametrosExtras();
    const filas = filasPab({
      nitPagador: p.extras_nit_pagador, tipoPago: p.extras_tipo_pago || "238", cuentaDebito: p.extras_cuenta_debito, tipoCuentaDebito: p.extras_tipo_cuenta_debito || "D",
      descripcion: `JORNALES ${desde.slice(8, 10)}-${hasta.slice(8, 10)}/${hasta.slice(5, 7)}`, fechaAplicacion: l.pagada_en ? dia(l.pagada_en) : fechaBogota(),
    }, bs.filter((b) => !b.efectivo)); // los de efectivo no van al banco
    return respuestaXlsx([{ nombre: "FORMATOPAB", filas }], `pago-jornales-bancolombia_${sufijo}.xlsx`);
  }
  const js = await prisma.jornal.findMany({ where: { liquidacion_id: l.id, anulado: false }, include: { empleado: { select: { nombre: true, documento: true } } }, orderBy: [{ fecha: "asc" }] });
  const jornales = [["Fecha", "Jornalero", "Cédula", "Para", "Qué hizo", "Valor"], ...js.map((j) => [dia(j.fecha), j.empleado.nombre, j.empleado.documento ?? "", ETIQUETA_UNIDAD[j.unidad as UnidadJornal] ?? j.unidad, j.descripcion, j.valor])];
  const personas = [["Jornalero", "Cédula", "Pago", "Banco", "Cuenta", "Tipo", "Total", "Falta para pagar"], ...bs.map((b) => [b.nombre, b.documento ?? "", b.efectivo ? "Efectivo" : "Banco", b.efectivo ? "" : b.bancoCodigo ? BANCOS[b.bancoCodigo] ?? String(b.bancoCodigo) : "", b.efectivo ? "" : b.cuenta ?? "", b.efectivo ? "" : b.tipoTransaccion ? TIPOS_CUENTA[b.tipoTransaccion] ?? "" : "", b.total, b.faltan.join(", ")])];
  return respuestaXlsx([{ nombre: "Por persona", filas: personas }, { nombre: "Jornales", filas: jornales }], `jornales_${sufijo}.xlsx`);
}
