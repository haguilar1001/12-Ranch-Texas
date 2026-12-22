"use server";

import { consultarQr } from "@/lib/bonos/qr-bd";
import { leerPayloadBono } from "@/lib/bonos/qr";
import { esSoloBonos, type BonoQrTiquete } from "@/lib/bonos/taquilla";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { registrarAuditoria } from "@/lib/audit";
import { turnoAbiertoDe } from "@/lib/caja/turno";
import { crearVenta } from "@/lib/ventas/registrar";
import type { EntradaVenta, ResultadoVenta } from "@/lib/ventas/tipos";
import { esCelularColombiano, esEmailValido } from "@/lib/contacto";
import { saldosRedimibles, type SaldoRedimible } from "@/lib/bonos/bonos-bd";
import { fechaBogota } from "@/lib/tiempo";
import { CON_TILDE, SIN_TILDE, palabrasBusqueda } from "@/lib/clientes/busqueda";

/**
 * Sin nombre y celular del comprador no hay venta. Excepción: un tiquete de solo bonos empresariales
 * va a nombre de la empresa y el celular es opcional.
 *
 * Es política de taquilla, no del núcleo: por eso se valida aquí, en la puerta, y no
 * dentro de `crearVenta` —que también usan los scripts de prueba e importación—. Y se
 * valida en el servidor además de en la pantalla, porque la pantalla se puede saltar.
 */
function validarComprador(e: EntradaVenta): string | null {
  if (!e.comprador_nombre?.trim()) return "Falta el nombre del comprador: es obligatorio para registrar la venta.";
  const celular = e.comprador_celular ?? "";
  if (!celular.trim() && !esSoloBonos(e)) return "Falta el celular del comprador: es obligatorio para registrar la venta.";
  if (celular.trim() && !esCelularColombiano(celular)) return "El celular debe tener 10 dígitos y empezar por 3.";
  if (e.comprador_email?.trim() && !esEmailValido(e.comprador_email)) return "El correo del comprador no es válido.";
  // Empresa: o se dan los dos datos, o ninguno — una razón social sin NIT (o al
  // revés) no sirve para el recibo de caja.
  const tieneRazon = !!e.comprador_razon_social?.trim();
  const tieneNit = !!e.comprador_nit?.trim();
  if (tieneRazon !== tieneNit) return "Para una compra a nombre de empresa, indica razón social Y NIT.";
  return null;
}

export interface ClienteEncontrado {
  nombre: string;
  documento: string | null;
  email: string | null;
  razon_social: string | null;
  nit: string | null;
}

/**
 * Busca el cliente maestro por celular, para SUGERIR sus datos en taquilla — nunca
 * se aplican solos. El celular se recicla y la gente lo cambia seguido en Colombia:
 * quien confirma que es la misma persona es el cajero, mirando al cliente en frente.
 */
export async function buscarClientePorCelular(celular: string): Promise<ClienteEncontrado | null> {
  const s = await obtenerSesion();
  if (!s || !["cajero", "supervisor", "administrador"].includes(s.rol)) return null;

  const limpio = celular.replace(/\D/g, "");
  if (limpio.length < 7) return null;

  const cliente = await prisma.cliente.findUnique({
    where: { celular: limpio },
    select: { nombre: true, documento: true, email: true, razon_social: true, nit: true, activo: true },
  });
  return cliente?.activo ? cliente : null;
}

export interface ClienteSugerido extends ClienteEncontrado {
  id: string;
  celular: string;
}

/**
 * Clientes activos cuyo nombre contiene TODAS las palabras digitadas, en cualquier orden y
 * sin importar tildes. Los de actividad más reciente primero. Se quitan las tildes con
 * `translate` (no pide la extensión `unaccent`) y se compara con `strpos`, así un "%" o un
 * "_" digitado no actúa como comodín.
 */
export async function buscarClientesPorNombre(q: string): Promise<ClienteSugerido[]> {
  const s = await obtenerSesion();
  if (!s || !["cajero", "supervisor", "administrador"].includes(s.rol)) return [];

  const palabras = palabrasBusqueda(String(q));
  if (palabras.length === 0) return [];
  const condiciones = palabras.map((p) => Prisma.sql`strpos(upper(translate(nombre, ${CON_TILDE}, ${SIN_TILDE})), ${p}) > 0`);

  return prisma.$queryRaw<ClienteSugerido[]>`
    SELECT id, nombre, celular, documento, email, razon_social, nit
    FROM clientes
    WHERE activo AND ${Prisma.join(condiciones, " AND ")}
    ORDER BY actualizado_en DESC
    LIMIT 8`;
}

/**
 * Bonos empresariales que se pueden redimir HOY (Bogotá): lote + paquete con saldo, sin vencer ni
 * cerrar. Se pide fresco cada vez que el cajero abre "Redimir bono"; el servidor vuelve a validar
 * todo bajo bloqueo al registrar la venta.
 *
 * `corrigeVentaId` (solo supervisor): lo que redimió esa venta vuelve a contar como disponible,
 * porque al guardar la corrección esas redenciones se anulan y la venta nueva las vuelve a tomar.
 */
export async function bonosRedimibles(corrigeVentaId?: string | null): Promise<{ ok: true; hoy: string; filas: SaldoRedimible[] } | { ok: false; error: string }> {
  const s = await obtenerSesion();
  if (!s || !["cajero", "supervisor", "administrador"].includes(s.rol)) return { ok: false, error: "Tu rol no puede redimir bonos." };
  const hoy = fechaBogota();
  let devolver: Map<string, number> | undefined;
  if (corrigeVentaId) {
    if (!tieneRol(s.rol, "supervisor")) return { ok: false, error: "Solo un supervisor puede corregir una venta." };
    const rs = await prisma.redencionBono.findMany({ where: { venta_id: corrigeVentaId, anulada: false, bono_qr_id: null }, select: { detalle_id: true, cantidad: true } });
    devolver = new Map();
    for (const r of rs) devolver.set(r.detalle_id, (devolver.get(r.detalle_id) ?? 0) + r.cantidad);
  }
  return { ok: true, hoy, filas: await saldosRedimibles(hoy, undefined, devolver) };
}

/** Revisa el QR de un bono al escanearlo. No lo gasta: eso pasa al registrar la venta, bajo bloqueo. */
export async function leerBonoQr(codigo: string, corrigeVentaId?: string | null): Promise<{ ok: true; bono: BonoQrTiquete } | { ok: false; error: string }> {
  const s = await obtenerSesion();
  if (!s || !["cajero", "supervisor", "administrador"].includes(s.rol)) return { ok: false, error: "Tu rol no puede redimir bonos." };
  if (corrigeVentaId && !tieneRol(s.rol, "supervisor")) return { ok: false, error: "Solo un supervisor puede corregir una venta." };
  const id = leerPayloadBono(codigo);
  if (!id) return { ok: false, error: "Ese código no es un bono del parque." };
  const r = await consultarQr(id, fechaBogota(), corrigeVentaId ?? null);
  return r.ok ? { ok: true, bono: r.datos } : r;
}

export async function registrarVenta(entrada: EntradaVenta): Promise<ResultadoVenta> {
  const s = await obtenerSesion();
  if (!s) return { ok: false, error: "Sesión expirada." };
  if (!["cajero", "supervisor", "administrador"].includes(s.rol)) {
    return { ok: false, error: "Tu rol no puede registrar ventas." };
  }

  const faltante = validarComprador(entrada);
  if (faltante) return { ok: false, error: faltante };

  const turno = await turnoAbiertoDe(s.id);
  if (!turno) return { ok: false, error: "No tienes un turno abierto." };

  return crearVenta(
    { usuarioId: s.id, usuarioNombre: s.nombre, usuarioRol: s.rol, turnoId: turno.id, cajaNombre: turno.caja.nombre },
    entrada,
  );
}

/**
 * Corregir una venta ya registrada. SOLO supervisor o administrador.
 *
 * No se edita en sitio: se anula la original con sus manillas y se crea una nueva
 * que la reemplaza, todo en una transacción. Así el cuadre de caja sigue cuadrando
 * y la auditoría conserva qué decía antes, qué dice ahora y quién lo cambió.
 *
 * La corregida se registra en el MISMO turno de la original, para que la plata no se
 * mueva de caja. Por eso el turno de la original tiene que seguir abierto: si ya se
 * cerró, la venta solo se puede anular.
 */
export async function corregirVenta(
  ventaId: string,
  entrada: EntradaVenta,
  motivo: string,
): Promise<ResultadoVenta> {
  const s = await obtenerSesion();
  if (!s) return { ok: false, error: "Sesión expirada." };
  if (!tieneRol(s.rol, "supervisor")) return { ok: false, error: "Solo un supervisor puede corregir una venta." };

  const limpio = motivo?.trim();
  if (!limpio) return { ok: false, error: "Indica el motivo de la corrección: queda en la auditoría." };

  const faltante = validarComprador(entrada);
  if (faltante) return { ok: false, error: faltante };

  const original = await prisma.venta.findUnique({
    where: { id: ventaId },
    include: { turno: { include: { caja: true } } },
  });
  if (!original) return { ok: false, error: "Venta no encontrada." };
  if (original.estado === "anulada") return { ok: false, error: "Esa venta ya está anulada: no hay nada que corregir." };
  if (!["abierto", "reabierto"].includes(original.turno.estado)) {
    return { ok: false, error: "El turno de esa venta ya está cerrado: a estas alturas solo se puede anular." };
  }

  const antes = {
    total_cobrado: original.total_cobrado,
    cantidad_asistentes: original.cantidad_asistentes,
    numero_venta: original.numero_venta,
  };

  const r = await crearVenta(
    {
      usuarioId: s.id,
      usuarioNombre: s.nombre,
      usuarioRol: s.rol,
      turnoId: original.turno_id,
      cajaNombre: original.turno.caja.nombre,
    },
    entrada,
    { ventaId, motivo: limpio },
  );

  if (!r.ok) return r;

  await registrarAuditoria({
    usuario_id: s.id,
    entidad: "venta",
    entidad_id: ventaId,
    accion: "corregir",
    datos_antes: antes,
    datos_despues: { motivo: limpio, venta_nueva: r.venta_id, numero_venta: r.numero_venta },
  });

  revalidatePath("/caja/ventas");
  revalidatePath(`/imprimir/venta/${ventaId}`);
  return r;
}
