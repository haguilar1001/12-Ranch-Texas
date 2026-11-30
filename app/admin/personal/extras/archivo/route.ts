import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota, horaBogota } from "@/lib/tiempo";
import { respuestaXlsx } from "@/lib/reportes/xlsx";
import { filasPab, filasP3, filasL15, ENCABEZADO_P3, ENCABEZADO_L15, BANCOS } from "@/lib/extras/extras";
import { beneficiariosLiquidacion, parametrosExtras, dia } from "@/lib/extras/extras-bd";
import { registrarAuditoria } from "@/lib/audit";

// Archivos de una liquidación de extras: pago Bancolombia (PAB), planos contables P-3 y L-15, y detalle.
export async function GET(req: Request) {
  const s = await obtenerSesion();
  if (!s || !tieneRol(s.rol, "supervisor")) return new Response("No autorizado", { status: 401 });
  const u = new URL(req.url);
  const tipo = u.searchParams.get("tipo") ?? "";
  const l = await prisma.liquidacionExtras.findUnique({ where: { id: u.searchParams.get("liq") ?? "" } });
  if (!l || l.estado === "anulada") return new Response("Liquidación no encontrada", { status: 404 });
  const [bs, p] = await Promise.all([beneficiariosLiquidacion(l.id), parametrosExtras()]);
  const desde = dia(l.desde), hasta = dia(l.hasta);
  const sufijo = `${desde}_${hasta}`;
  const fechaPago = l.pagada_en ? dia(l.pagada_en) : fechaBogota();
  const hora = horaBogota().replace(/\D/g, "").padEnd(6, "0").slice(0, 6);
  await registrarAuditoria({ usuario_id: s.id, entidad: "liquidacion_extras", entidad_id: l.id, accion: `descargar_${tipo}` });

  if (tipo === "pab") {
    const filas = filasPab({
      nitPagador: p.extras_nit_pagador, tipoPago: p.extras_tipo_pago || "238", cuentaDebito: p.extras_cuenta_debito, tipoCuentaDebito: p.extras_tipo_cuenta_debito || "D",
      descripcion: `EXTRAS ${desde.slice(8, 10)}-${hasta.slice(8, 10)}/${hasta.slice(5, 7)}`, fechaAplicacion: fechaPago,
    }, bs);
    return respuestaXlsx([{ nombre: "FORMATOPAB", filas }], `pago-extras-bancolombia_${sufijo}.xlsx`);
  }
  if (tipo === "p3" || tipo === "l15") {
    const base = { empresa: p.extras_empresa, fecha: tipo === "p3" ? hasta : fechaPago, cuentaGasto: p.extras_cuenta_gasto, cuentaPasivo: p.extras_cuenta_pasivo, cuentaBanco: p.extras_cuenta_banco, numeroCausado: l.numero_p3 ?? 0, horaHHMMSS: hora };
    const datos = tipo === "p3" ? filasP3({ ...base, numero: l.numero_p3 ?? 0 }, bs) : filasL15({ ...base, numero: l.numero_l15 ?? Number(p.extras_consecutivo_l15) ?? 0 }, bs);
    const encabezado = tipo === "p3" ? ENCABEZADO_P3 : ENCABEZADO_L15;
    const filas = [[p.extras_empresa], ["MODELO PARA LA IMPORTACION DE MOVIMIENTO CONTABLE"], [tipo === "p3" ? `EXTRAS DEL ${desde} AL ${hasta}` : "TEF"], [], encabezado, ...datos];
    return respuestaXlsx([{ nombre: tipo === "p3" ? "Plano" : "PlanoTransferencias", filas }], `plano-${tipo === "p3" ? "P3" : "L15"}-extras_${sufijo}.xlsx`);
  }
  // Detalle: persona, días y valores.
  const js = await prisma.jornadaExtra.findMany({ where: { liquidacion_id: l.id, anulado: false }, include: { empleado: { select: { nombre: true, documento: true } }, cargo: { select: { nombre: true } }, area: { select: { nombre: true } } }, orderBy: [{ fecha: "asc" }] });
  const jornadas = [["Fecha", "Persona", "Documento", "Cargo", "Área", "Tipo de día", "Valor"], ...js.map((j) => [dia(j.fecha), j.empleado.nombre, j.empleado.documento ?? "", j.cargo.nombre, j.area?.nombre ?? "", j.tipo_dia === "ordinario" ? "Ordinario" : "Domingo/festivo", j.valor])];
  const personas = [["Persona", "Documento", "Banco", "Cuenta", "Total", "Falta para pagar"], ...bs.map((b) => [b.nombre, b.documento ?? "", b.bancoCodigo ? BANCOS[b.bancoCodigo] ?? String(b.bancoCodigo) : "", b.cuenta ?? "", b.total, b.faltan.join(", ")])];
  return respuestaXlsx([{ nombre: "Por persona", filas: personas }, { nombre: "Jornadas", filas: jornadas }], `extras_${sufijo}.xlsx`);
}
