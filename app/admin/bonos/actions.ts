"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { formatearCOP } from "@/lib/dinero/cop";
import { crearEntregaBono, anularEntregaBono, cambiarVencimientoEntrega, cambiarValorPaquete, cerrarVencidos } from "@/lib/bonos/bonos-bd";
import { empresaConMismoNombre, type LineaEntregaEntrada } from "@/lib/bonos/bonos";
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
  clienteId: string; lote: number; fechaEntrega: string; vence: string | null; motivoVence: string | null;
  lineas: LineaEntregaEntrada[];
  observaciones?: string | null; generarCuentaCobrar: boolean;
}

export async function registrarEntrega(e: EntradaEntrega): Promise<Resultado> {
  const s = await sesion("supervisor");
  if (!s) return { ok: false, error: "No autorizado." };
  const r = await crearEntregaBono(e, s.id, fechaBogota(), tieneRol(s.rol, "administrador"));
  if (!r.ok) return { ok: false, error: r.error };
  refrescar();
  return { ok: true, destino: `/admin/bonos/lote/${e.fechaEntrega.slice(0, 4)}/${e.lote}` };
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
