"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { formatearCOP, formatearMiles } from "@/lib/dinero/cop";
import { crearEntregaBono, anularEntregaBono, cambiarVencimientoEntrega, cambiarValorPaquete, cerrarVencidos } from "@/lib/bonos/bonos-bd";
import { empresaConMismoNombre, type LineaEntregaEntrada } from "@/lib/bonos/bonos";
import { generarQrsTx, qrsPorEnviar } from "@/lib/bonos/qr-bd";
import { pdfBonos } from "@/lib/bonos/qr-pdf";
import { enviarCorreo } from "@/lib/correo/brevo";
import { registrarAuditoria } from "@/lib/audit";
import { guardarCliente, type EntradaCliente } from "../cxc/actions";

export interface Resultado { ok: boolean; error?: string; aviso?: string; destino?: string }

// Quién puede qué: ver y operar entregas = supervisor (como cartera). Cambiar valores del catálogo
// y cerrar vencidos (convierte saldo en ingreso) = administrador.
async function sesion(nivel: "supervisor" | "administrador") {
  const s = await obtenerSesion();
  return s && tieneRol(s.rol, nivel) ? s : null;
}

const refrescar = () => ["/admin/bonos", "/admin/bonos/paquetes", "/admin/bonos/cierre", "/admin/cxc"].forEach((r) => revalidatePath(r));

export interface EntradaEntrega {
  clienteId: string; lote: number | null; fechaEntrega: string; vence: string | null; motivoVence: string | null;
  lineas: LineaEntregaEntrada[];
  observaciones?: string | null; generarCuentaCobrar: boolean; conQr: boolean;
}

export async function registrarEntrega(e: EntradaEntrega): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const r = await crearEntregaBono(e, s.id, fechaBogota(), tieneRol(s.rol, "administrador"));
  if (!r.ok) return { ok: false, error: r.error };
  refrescar();
  return { ok: true, destino: `/admin/bonos/lote/${e.fechaEntrega.slice(0, 4)}/${r.datos.lote}` };
}

/** Crea los QR de una entrega que se registró sin ellos (o los que falten). */
export async function generarQrs(entregaId: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const r = await prisma.$transaction((tx) => generarQrsTx(tx, entregaId, s.id));
  if (!r.ok) return { ok: false, error: r.error };
  if (r.datos === 0) return { ok: false, error: "No hay bonos con saldo que necesiten QR." };
  await registrarAuditoria({ usuario_id: s.id, entidad: "entrega_bono", entidad_id: entregaId, accion: "generar_qr", datos_despues: { qrs: r.datos } });
  refrescar();
  revalidatePath("/admin/bonos/lote/[anio]/[numero]", "page");
  return { ok: true, aviso: `Se crearon ${formatearMiles(r.datos)} QR.` };
}

/** Peso máximo del PDF adjunto: por encima, los correos suelen rebotar. */
const MAX_ADJUNTO = 9_000_000;
const escapar = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Envía a la empresa un correo con el PDF de los QR sin usar de la entrega. */
export async function enviarQrs(entregaId: string, correo: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const para = correo.trim().toLowerCase();
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(para)) return { ok: false, error: "Escribe un correo válido (uno solo)." };
  if (!process.env.BREVO_API_KEY?.trim() || !process.env.BREVO_SENDER_EMAIL?.trim()) return { ok: false, error: "El correo no está configurado en el servidor (faltan BREVO_API_KEY y BREVO_SENDER_EMAIL). Mientras tanto, descarga el PDF y envíalo tú." };
  const e = await qrsPorEnviar(entregaId);
  if (!e || e.bonos.length === 0) return { ok: false, error: "Esta entrega no tiene QR por usar." };
  const pdf = await pdfBonos(e);
  if (pdf.length > MAX_ADJUNTO) return { ok: false, error: "El PDF es muy pesado para el correo. Descárgalo y compártelo por otro medio." };
  const n = e.bonos.length;
  const r = await enviarCorreo({
    para: [para],
    asunto: `Bonos Parque Ranch Texas · Lote ${e.lote}`,
    html: `<p>Hola, <b>${escapar(e.empresa)}</b>:</p>
<p>Adjuntamos ${n === 1 ? "su bono" : `sus <b>${formatearMiles(n)} bonos</b>`} para el Parque Ranch Texas (lote ${e.lote}). El PDF trae un bono por página, cada uno con su código QR.</p>
<ul><li>Cada QR es para una persona y se usa <b>una sola vez</b>.</li><li>Se presenta en la taquilla, impreso o en el celular.</li><li>Válidos hasta el <b>${e.vence.split("-").reverse().join("/")}</b>, ese día incluido.</li></ul>
<p>Entregue a cada persona solo su página: quien tenga el código puede usarlo.</p><p>Parque Ranch Texas</p>`,
    adjuntos: [{ nombre: `bonos-lote-${e.lote}-entrega-${e.numero}.pdf`, contenido: pdf }],
  });
  if (!r.ok) return { ok: false, error: `No se pudo enviar: ${r.error}` };
  await prisma.entregaBono.update({ where: { id: entregaId }, data: { qr_enviado_a: para, qr_enviado_en: new Date(), actualizado_por: s.id } });
  await registrarAuditoria({ usuario_id: s.id, entidad: "entrega_bono", entidad_id: entregaId, accion: "enviar_qr", datos_despues: { para, qrs: n } });
  revalidatePath("/admin/bonos/lote/[anio]/[numero]", "page");
  return { ok: true, aviso: `Enviado a ${para}: ${formatearMiles(n)} QR.` };
}

export interface EmpresaBono { id: string; nombre: string; nit: string | null }

/**
 * Crea la empresa sin salir de "Nueva entrega". Es el mismo cliente de Cuentas por cobrar (mismas
 * validaciones y auditoría). Además no deja repetir el nombre: una empresa duplicada partiría en
 * dos sus lotes y su cartera.
 */
export async function crearEmpresa(e: { nombre: string; nit: string; tipo: EntradaCliente["tipo"]; contacto: string; telefono: string; email: string }): Promise<Resultado & { empresa?: EmpresaBono }> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const igual = empresaConMismoNombre(e.nombre, await prisma.clienteCredito.findMany({ select: { nombre: true, activo: true } }));
  if (igual) return { ok: false, error: igual.activo ? `${igual.nombre} ya existe: escógela en la lista.` : `${igual.nombre} ya existe pero está inactiva: actívala en Cuentas por cobrar.` };
  const r = await guardarCliente(null, { ...e, plazo: 30 });
  if (!r.ok || !r.id) return { ok: false, error: r.error ?? "No se pudo crear la empresa." };
  const empresa = await prisma.clienteCredito.findUnique({ where: { id: r.id }, select: { id: true, nombre: true, nit: true } });
  return empresa ? { ok: true, empresa } : { ok: false, error: "No se pudo crear la empresa." };
}

export async function anularEntrega(entregaId: string, motivo: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const r = await anularEntregaBono(entregaId, motivo, s.id);
  if (!r.ok) return { ok: false, error: r.error };
  refrescar();
  revalidatePath("/admin/bonos/lote/[anio]/[numero]", "page");
  return { ok: true };
}

export async function cambiarVencimiento(entregaId: string, nueva: string, motivo: string): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const r = await cambiarVencimientoEntrega(entregaId, nueva, motivo, s.id);
  if (!r.ok) return { ok: false, error: r.error };
  refrescar();
  revalidatePath("/admin/bonos/lote/[anio]/[numero]", "page");
  return { ok: true };
}

export async function registrarValorPaquete(paqueteId: string, v: { valorParque: number; valorRestaurante: number; vigenteDesde: string; motivo: string }): Promise<Resultado> {
  const s = await sesion("administrador");
  if (!s) return { ok: false, error: "Solo el administrador cambia los valores de los paquetes." };
  const r = await cambiarValorPaquete(paqueteId, v, s.id);
  if (!r.ok) return { ok: false, error: r.error };
  refrescar();
  return { ok: true };
}

export async function cerrarVencidosAhora(): Promise<Resultado> {
  const s = await sesion("administrador");
  if (!s) return { ok: false, error: "Solo el administrador cierra los vencidos." };
  let r;
  try {
    r = await cerrarVencidos(fechaBogota(), s.id);
  } catch (e) {
    refrescar();
    return { ok: false, error: `El cierre se interrumpió: ${e instanceof Error ? e.message : String(e)}. Recarga para ver qué quedó cerrado y vuelve a intentarlo (lo ya cerrado no se repite).` };
  }
  refrescar();
  const hecho = r.entregas === 0
    ? "No se cerró ninguna entrega."
    : `Se cerraron ${r.entregas} entrega(s), ${r.lineas} línea(s) y ${r.cantidad} bono(s): ${formatearCOP(r.valorParque)} de ingreso del parque.`;
  if (r.fallidas.length > 0) {
    return { ok: false, error: `${hecho} ${r.fallidas.length} entrega(s) NO se pudieron cerrar (${r.fallidas.map((f) => f.error).join(" · ")}). Vuelve a intentarlo: lo ya cerrado no se repite.` };
  }
  if (r.entregas === 0) return { ok: true, aviso: "No había nada por cerrar." };
  return { ok: true, aviso: hecho };
}
