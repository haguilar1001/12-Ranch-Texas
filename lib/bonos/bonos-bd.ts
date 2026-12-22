import { Prisma } from "@prisma/client";
import { prisma, type Tx } from "@/lib/db";
import { registrarAuditoria } from "@/lib/audit";
import { aplicarSaldoAFavorTx } from "@/lib/cxc/cxc-bd";
import { fechaBogota } from "@/lib/tiempo";
import {
  validarEntrega, validarAnulacionEntrega, validarCambioVencimiento, validarValorPaquete, validarRedencion,
  valorVigente, totalesEntrega, totalizar, estadoLinea, saldoLinea, cantidadActiva, vencimientosPorRegistrar, estaVencida,
  validarTotalesEntrega, aplicarDescuento, siguienteLote, valoresDeTarifas, idDeTarifa, tipoDeTarifa, entregaCerrable, ingresoVencidos, cantidadARevencer, repartirRetoma,
  type EntregaEntrada, type EstadoBono, type Res, type Totales, type ValorPaquete,
} from "./bonos";
import { tipoEnBotonera } from "./taquilla";
import { generarQrsTx } from "./qr-bd";

// Bonos empresariales: operaciones dentro de transacciones y consultas. La lógica está en ./bonos (pura).
// Toda fecha que entra o sale es "YYYY-MM-DD" (día de Bogotá); `hoy` lo calcula quien llama con
// fechaBogota() de lib/tiempo.

const dia = (d: Date) => d.toISOString().slice(0, 10);
const aFecha = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T00:00:00Z`);
const restarDia = (yyyyMmDd: string) => { const d = aFecha(yyyyMmDd); d.setUTCDate(d.getUTCDate() - 1); return dia(d); };

/** Error de negocio dentro de una transacción: se devuelve como { ok: false } y deshace todo. */
class ErrorBonos extends Error {}
async function enTransaccion<T>(fn: (tx: Tx) => Promise<T>): Promise<Res<T>> {
  try {
    return { ok: true, datos: await prisma.$transaction(fn) };
  } catch (e) {
    if (e instanceof ErrorBonos) return { ok: false, error: e.message };
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, error: "Otro usuario acaba de registrar lo mismo. Recarga e intenta de nuevo." };
    throw e;
  }
}

// ------------------------------------------------------------------ Bloqueos
// Orden fijo para no generar interbloqueos: primero la(s) entrega(s), después sus líneas.
// Cierre, anulación, cambio de vencimiento y redención pasan todos por aquí.

/** Bloquea la entrega (FOR UPDATE) y devuelve su estado leído DESPUÉS del bloqueo. */
async function bloquearEntrega(tx: Tx, entregaId: string) {
  const r = await tx.$queryRaw<{ id: string; estado: string; cerrada_en: Date | null; vence: Date; fecha_entrega: Date }[]>`
    SELECT id, estado::text AS estado, cerrada_en, vence, fecha_entrega FROM entregas_bono WHERE id = ${entregaId} FOR UPDATE`;
  return r[0] ?? null;
}

/** Bloquea las líneas de una entrega (FOR UPDATE) para leer sus redenciones sin carreras. */
async function bloquearLineasEntrega(tx: Tx, entregaId: string) {
  await tx.$queryRaw`SELECT id FROM entregas_bono_detalle WHERE entrega_id = ${entregaId} ORDER BY id FOR UPDATE`;
}

const CAMBIO_CONCURRENTE = "La entrega cambió mientras tanto (ya se cerró por vencimiento o se anuló). Recarga la página.";

// ------------------------------------------------------------------ Catálogo de paquetes

export interface PaqueteVista { id: string; nombre: string; descripcion: string | null; orden: number; activo: boolean; valor: ValorPaquete | null; historial: ValorPaquete[]; /** Tarifa de taquilla: el valor se cambia en Tarifas, no aquí. */ deTaquilla: boolean }

const aValor = (v: { valor_parque: number; valor_restaurante: number; vigente_desde: Date; vigente_hasta: Date | null }): ValorPaquete => ({
  valorParque: v.valor_parque, valorRestaurante: v.valor_restaurante, vigenteDesde: dia(v.vigente_desde), vigenteHasta: v.vigente_hasta ? dia(v.vigente_hasta) : null,
});

const valoresDeTipo = (ts: { valor: number; vigente_desde: Date; vigente_hasta: Date | null }[]) =>
  valoresDeTarifas(ts.map((t) => ({ valor: t.valor, desde: t.vigente_desde, hasta: t.vigente_hasta })));

/** ¿Esta tarifa de taquilla se puede vender en bonos? Las "solo administrador" conservan esa regla. */
const tipoVendibleEnBonos = (t: { codigo: string; activo: boolean; solo_administrador: boolean }, hoy: string, esAdmin: boolean) =>
  t.activo && tipoEnBotonera(t.codigo, hoy) && (esAdmin || !t.solo_administrador);

/** Paquetes propios de bonos y, después, las tarifas de taquilla, con el valor vigente en `fecha` (y su historial). */
export async function catalogoPaquetes(fecha: string, soloActivos = true, esAdmin = false): Promise<PaqueteVista[]> {
  const [ps, tipos] = await Promise.all([
    prisma.paqueteBono.findMany({
      where: { tipo_visitante_id: null, ...(soloActivos ? { activo: true } : {}) },
      include: { valores: { orderBy: { vigente_desde: "desc" } } },
      orderBy: [{ orden: "asc" }, { nombre: "asc" }],
    }),
    prisma.tipoVisitante.findMany({ where: { activo: true }, include: { tarifas: true }, orderBy: [{ orden: "asc" }, { nombre: "asc" }] }),
  ]);
  const deTaquilla = tipos.filter((t) => tipoVendibleEnBonos(t, fecha, esAdmin)).map((t) => {
    const historial = valoresDeTipo(t.tarifas);
    return { id: idDeTarifa(t.id), nombre: t.nombre, descripcion: null, orden: t.orden, activo: true, valor: valorVigente(historial, fecha), historial, deTaquilla: true };
  }).filter((t) => t.historial.length > 0);
  return [...ps.map((p) => {
    const historial = p.valores.map(aValor);
    return { id: p.id, nombre: p.nombre, descripcion: p.descripcion, orden: p.orden, activo: p.activo, valor: valorVigente(historial, fecha), historial, deTaquilla: false };
  }), ...deTaquilla];
}

/**
 * Paquete de bono de una tarifa de taquilla; se crea la primera vez que se vende. Devuelve sus valores
 * tomados de las tarifas.
 */
async function paqueteDeTarifaTx(tx: Tx, tipoId: string, usuarioId: string, hoy: string, esAdmin: boolean) {
  const t = await tx.tipoVisitante.findUnique({ where: { id: tipoId }, include: { tarifas: true, paquete_bono: true } });
  if (!t || !tipoVendibleEnBonos(t, hoy, esAdmin)) throw new ErrorBonos("Una de las tarifas de taquilla no existe, está inactiva o es solo del administrador.");
  let p = t.paquete_bono;
  if (!p) {
    // El nombre es único: si ya hay un paquete propio con ese nombre, este se distingue.
    const repetido = await tx.paqueteBono.findUnique({ where: { nombre: t.nombre }, select: { id: true } });
    p = await tx.paqueteBono.create({ data: { nombre: repetido ? `${t.nombre} (TAQUILLA)` : t.nombre, orden: 1000 + t.orden, tipo_visitante_id: t.id, creado_por: usuarioId } });
  }
  return { id: p.id, nombre: p.nombre, activo: p.activo, valores: valoresDeTipo(t.tarifas) };
}

/** Nuevo valor de un paquete desde una fecha: cierra el vigente el día anterior y abre otra fila. */
export async function cambiarValorPaquete(paqueteId: string, v: { valorParque: number; valorRestaurante: number; vigenteDesde: string; motivo: string }, usuarioId: string): Promise<Res<null>> {
  const val = validarValorPaquete(v);
  if (!val.ok) return val;
  const r = await enTransaccion(async (tx) => {
    const p = await tx.paqueteBono.findUnique({ where: { id: paqueteId }, include: { valores: true } });
    if (!p) throw new ErrorBonos("El paquete no existe.");
    if (p.tipo_visitante_id) throw new ErrorBonos("Este paquete es una tarifa de taquilla: su valor se cambia en Tarifas.");
    if (p.valores.some((x) => dia(x.vigente_desde) >= v.vigenteDesde)) throw new ErrorBonos("Ya hay un valor que arranca en esa fecha o después.");
    await tx.paqueteBonoValor.updateMany({
      where: { paquete_id: paqueteId, OR: [{ vigente_hasta: null }, { vigente_hasta: { gte: aFecha(v.vigenteDesde) } }] },
      data: { vigente_hasta: aFecha(restarDia(v.vigenteDesde)), actualizado_por: usuarioId },
    });
    await tx.paqueteBonoValor.create({
      data: { paquete_id: paqueteId, valor_parque: v.valorParque, valor_restaurante: v.valorRestaurante, vigente_desde: aFecha(v.vigenteDesde), motivo_cambio: v.motivo, creado_por: usuarioId },
    });
    return null;
  });
  if (r.ok) await registrarAuditoria({ usuario_id: usuarioId, entidad: "paquete_bono", entidad_id: paqueteId, accion: "cambio_valor", datos_despues: v });
  return r;
}

// ------------------------------------------------------------------ Entregas

export interface EntregaNueva extends EntregaEntrada {
  observaciones?: string | null;
  /** Crea la cuenta por cobrar a la empresa (origen "bonos") solo por la parte de PARQUE, vence el día de la entrega. */
  generarCuentaCobrar: boolean;
  /** Crea un QR por bono: ese lote se redime solo escaneando. */
  conQr?: boolean;
}

/**
 * Registra una entrega de bonos. Los valores unitarios se toman del catálogo vigente en la fecha
 * de entrega, o de la tarifa de taquilla de ese día (nunca del formulario). Con `lote` null crea uno nuevo con número automático;
 * con número, lo crea si no existe y si existe debe ser de la misma empresa.
 */
export async function crearEntregaBono(e: EntregaNueva, usuarioId: string, hoy: string, esAdmin = false): Promise<Res<{ id: string; numero: number; loteId: string; lote: number; total: number }>> {
  const val = validarEntrega(e, hoy);
  if (!val.ok) return val;
  const { anio, vence, motivoVence } = val.datos;

  const r = await enTransaccion(async (tx) => {
    const cliente = await tx.clienteCredito.findUnique({ where: { id: e.clienteId } });
    if (!cliente || !cliente.activo) throw new ErrorBonos("La empresa no existe o está inactiva.");

    const ids = [...new Set(e.lineas.map((l) => l.paqueteId))];
    const propios = await tx.paqueteBono.findMany({ where: { id: { in: ids.filter((x) => !tipoDeTarifa(x)) }, tipo_visitante_id: null }, include: { valores: true } });
    const paquetes = new Map(propios.map((p) => [p.id, { id: p.id, nombre: p.nombre, activo: p.activo, valores: p.valores.map(aValor) }]));
    for (const x of ids) {
      const tipoId = tipoDeTarifa(x);
      if (tipoId) paquetes.set(x, await paqueteDeTarifaTx(tx, tipoId, usuarioId, hoy, esAdmin));
    }
    const lineas = e.lineas.map((l) => {
      const p = paquetes.get(l.paqueteId);
      if (!p || !p.activo) throw new ErrorBonos("Uno de los paquetes no existe o está inactivo.");
      const v = valorVigente(p.valores, e.fechaEntrega);
      if (!v) throw new ErrorBonos(`El paquete ${p.nombre} no tiene valor vigente al ${e.fechaEntrega}.`);
      const d = aplicarDescuento(v.valorParque, l.descuento);
      if (!d.ok) throw new ErrorBonos(`${p.nombre}: ${d.error}`);
      return { paqueteId: p.id, cantidad: l.cantidad, descripcion: l.descripcion?.trim() || null, ...d.datos, valorRestaurante: v.valorRestaurante };
    });
    const lim = validarTotalesEntrega(lineas);
    if (!lim.ok) throw new ErrorBonos(lim.error);
    const tot = totalesEntrega(lineas);

    let numeroLote = e.lote;
    if (numeroLote === null) {
      // Candado por año: dos entregas a la vez no toman el mismo consecutivo.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lote_bono|${anio}`}))`;
      const usados = await tx.loteBono.findMany({ where: { anio }, select: { numero: true } });
      numeroLote = siguienteLote(anio, usados.map((x) => x.numero));
    }
    let lote = await tx.loteBono.findUnique({ where: { anio_numero: { anio, numero: numeroLote } } });
    if (lote && lote.cliente_id !== e.clienteId) {
      const otro = await tx.clienteCredito.findUnique({ where: { id: lote.cliente_id }, select: { nombre: true } });
      throw new ErrorBonos(`El lote ${numeroLote} de ${anio} ya es de ${otro?.nombre ?? "otra empresa"}.`);
    }
    lote ??= await tx.loteBono.create({ data: { anio, numero: numeroLote, cliente_id: e.clienteId, creado_por: usuarioId } });

    const ent = await tx.entregaBono.create({
      data: {
        lote_id: lote.id, fecha_entrega: aFecha(e.fechaEntrega), vence: aFecha(vence), motivo_vence: motivoVence, observaciones: e.observaciones?.trim() || null,
        cantidad_total: tot.cantidad, total_parque: tot.parque, total_restaurante: tot.restaurante, creado_por: usuarioId,
      },
    });
    await tx.entregaBonoDetalle.createMany({
      data: lineas.map((l) => ({
        entrega_id: ent.id, paquete_id: l.paqueteId, cantidad: l.cantidad, valor_parque: l.valorParque, valor_restaurante: l.valorRestaurante,
        descuento_parque: l.descuento, descuento_porcentaje: l.porcentaje, descripcion: l.descripcion, creado_por: usuarioId,
      })),
    });

    if (e.conQr) {
      const q = await generarQrsTx(tx, ent.id, usuarioId);
      if (!q.ok) throw new ErrorBonos(q.error);
    }

    // La empresa le paga al parque solo la parte de parque; el restaurante le cobra aparte (2026-12-21).
    if (e.generarCuentaCobrar && tot.parque > 0) {
      await tx.cuentaCobrar.create({
        data: {
          cliente_id: e.clienteId, origen: "bonos", entrega_bono_id: ent.id, fecha: aFecha(e.fechaEntrega), vence: aFecha(e.fechaEntrega),
          concepto: `BONOS LOTE ${numeroLote}/${anio} · ENTREGA N.° ${ent.numero} · ${tot.cantidad} BONOS`, valor: tot.parque, creado_por: usuarioId,
        },
      });
      await aplicarSaldoAFavorTx(tx, e.clienteId, usuarioId);
    }
    return { id: ent.id, numero: ent.numero, loteId: lote.id, lote: numeroLote, total: tot.total };
  });
  if (r.ok) {
    await registrarAuditoria({
      usuario_id: usuarioId, entidad: "entrega_bono", entidad_id: r.datos.id, accion: "crear",
      datos_despues: { lote: r.datos.lote, anio, fechaEntrega: e.fechaEntrega, vence, lineas: e.lineas.map((l) => ({ ...l, descuento: l.descuento ? { ...l.descuento } : null })), total: r.datos.total, cxc: e.generarCuentaCobrar, conQr: !!e.conQr },
    });
  }
  return r;
}

/** Anula una entrega (sin redenciones y sin cierre). Su cuenta por cobrar se anula y lo abonado queda a favor. */
export async function anularEntregaBono(entregaId: string, motivo: string, usuarioId: string): Promise<Res<null>> {
  const r = await enTransaccion(async (tx) => {
    // Bloqueo: entrega y líneas, para que ninguna redención o cierre entre mientras se cuentan.
    if (!(await bloquearEntrega(tx, entregaId))) throw new ErrorBonos("La entrega no existe.");
    await bloquearLineasEntrega(tx, entregaId);
    const ent = await tx.entregaBono.findUnique({
      where: { id: entregaId },
      include: { detalle: { include: { redenciones: { where: { anulada: false }, select: { id: true } } } }, cuenta_cobrar: true },
    });
    if (!ent) throw new ErrorBonos("La entrega no existe.");
    const v = validarAnulacionEntrega(
      { anulada: ent.estado === "anulada", redencionesActivas: ent.detalle.reduce((t, d) => t + d.redenciones.length, 0), cerrada: !!ent.cerrada_en },
      motivo,
    );
    if (!v.ok) throw new ErrorBonos(v.error);
    const u = await tx.entregaBono.updateMany({
      where: { id: ent.id, estado: "activa", cerrada_en: null },
      data: { estado: "anulada", motivo_anulacion: motivo.trim(), anulado_por: usuarioId, anulado_en: new Date(), actualizado_por: usuarioId },
    });
    if (u.count === 0) throw new ErrorBonos(CAMBIO_CONCURRENTE);
    const c = ent.cuenta_cobrar;
    if (c && c.estado !== "anulada") {
      await tx.aplicacionAbono.updateMany({ where: { cuenta_cobrar_id: c.id, anulada: false }, data: { anulada: true, actualizado_por: usuarioId } });
      await tx.cuentaCobrar.update({ where: { id: c.id }, data: { estado: "anulada", motivo_anulacion: `ANULACIÓN ENTREGA DE BONOS: ${motivo.trim()}`, anulado_por: usuarioId, anulado_en: new Date(), actualizado_por: usuarioId } });
      // Lo que estaba abonado a esta cuenta queda a favor y se cruza con otras pendientes (igual que en Cartera).
      await aplicarSaldoAFavorTx(tx, c.cliente_id, usuarioId);
    }
    return null;
  });
  if (r.ok) await registrarAuditoria({ usuario_id: usuarioId, entidad: "entrega_bono", entidad_id: entregaId, accion: "anular", datos_despues: { motivo } });
  return r;
}

/** Prórroga o corrección del vencimiento de una entrega (antes del cierre), con motivo. */
export async function cambiarVencimientoEntrega(entregaId: string, nueva: string, motivo: string, usuarioId: string): Promise<Res<null>> {
  let antes = "";
  const r = await enTransaccion(async (tx) => {
    const ent = await bloquearEntrega(tx, entregaId);
    if (!ent) throw new ErrorBonos("La entrega no existe.");
    antes = dia(ent.vence);
    const v = validarCambioVencimiento({ anulada: ent.estado === "anulada", cerrada: !!ent.cerrada_en, fechaEntrega: dia(ent.fecha_entrega), vence: antes }, nueva, motivo);
    if (!v.ok) throw new ErrorBonos(v.error);
    const u = await tx.entregaBono.updateMany({ where: { id: ent.id, estado: "activa", cerrada_en: null }, data: { vence: aFecha(nueva), motivo_vence: motivo.trim(), actualizado_por: usuarioId } });
    if (u.count === 0) throw new ErrorBonos(CAMBIO_CONCURRENTE);
    return null;
  });
  if (r.ok) await registrarAuditoria({ usuario_id: usuarioId, entidad: "entrega_bono", entidad_id: entregaId, accion: "cambio_vencimiento", datos_antes: { vence: antes }, datos_despues: { vence: nueva, motivo } });
  return r;
}

// ------------------------------------------------------------------ Cierre de vencidos

export interface ResultadoCierre {
  entregas: number; lineas: number; cantidad: number;
  /** Ingreso del parque (solo parque). */
  valorParque: number;
  /** Informativo: el restaurante cobra aparte, NO es ingreso del parque. */
  valorRestaurante: number;
  /** Entregas que no se pudieron cerrar (las demás sí quedaron cerradas). */
  fallidas: { entregaId: string; error: string }[];
}

/**
 * Cierra las entregas cuya vigencia ya pasó (vence < hoy): registra el saldo de cada línea como
 * VencimientoBono y marca la entrega como cerrada. Ingreso del parque = solo la parte de parque.
 * Idempotente: una entrega cerrada no se vuelve a tocar, y VencimientoBono es único por línea.
 * Cada entrega va en su propia transacción y con su auditoría: si una falla, las demás siguen y
 * el resultado dice cuáles fallaron.
 */
export async function cerrarVencidos(hoy: string, usuarioId: string | null): Promise<ResultadoCierre> {
  const pendientes = await prisma.entregaBono.findMany({
    where: { estado: "activa", cerrada_en: null, vence: { lt: aFecha(hoy) } },
    select: { id: true },
    orderBy: { vence: "asc" },
  });
  const res: ResultadoCierre = { entregas: 0, lineas: 0, cantidad: 0, valorParque: 0, valorRestaurante: 0, fallidas: [] };
  for (const { id } of pendientes) {
    try {
      const hecho = await prisma.$transaction(async (tx) => {
        // Reclama la entrega con el MISMO criterio de la búsqueda: si otro proceso la cerró o la
        // prorrogaron mientras tanto (vence ya no es < hoy), no se toca. El updateMany bloquea la fila.
        const claim = await tx.entregaBono.updateMany({
          where: { id, estado: "activa", cerrada_en: null, vence: { lt: aFecha(hoy) } },
          data: { cerrada_en: new Date(), cerrada_por: usuarioId, actualizado_por: usuarioId },
        });
        if (claim.count === 0) return null;
        // Bloquea las líneas antes de leer las redenciones: ninguna redención entra a la vez.
        await bloquearLineasEntrega(tx, id);
        const ent = await tx.entregaBono.findUniqueOrThrow({
          where: { id },
          include: { detalle: { include: { redenciones: { select: { cantidad: true, anulada: true } }, vencimiento: { select: { id: true } } } } },
        });
        if (!entregaCerrable({ anulada: ent.estado === "anulada", cerrada: false, vence: dia(ent.vence) }, hoy)) throw new Error("La entrega dejó de estar vencida.");
        const regs = vencimientosPorRegistrar({
          vence: dia(ent.vence), anulada: false,
          lineas: ent.detalle.map((d) => ({ id: d.id, cantidad: d.cantidad, redimido: cantidadActiva(d.redenciones), yaCerrada: !!d.vencimiento, valorParque: d.valor_parque, valorRestaurante: d.valor_restaurante })),
        }, hoy);
        if (regs.length) {
          await tx.vencimientoBono.createMany({
            data: regs.map((v) => ({ detalle_id: v.detalleId, fecha: ent.vence, cantidad: v.cantidad, valor_parque: v.valorParque, valor_restaurante: v.valorRestaurante, creado_por: usuarioId })),
            skipDuplicates: true,
          });
        }
        return regs;
      });
      if (!hecho) continue;
      const t = { lineas: hecho.length, cantidad: 0, valorParque: 0, valorRestaurante: 0 };
      for (const v of hecho) { t.cantidad += v.cantidad; t.valorParque += v.valorParque; t.valorRestaurante += v.valorRestaurante; }
      res.entregas += 1; res.lineas += t.lineas; res.cantidad += t.cantidad; res.valorParque += t.valorParque; res.valorRestaurante += t.valorRestaurante;
      try {
        await registrarAuditoria({ usuario_id: usuarioId, entidad: "entrega_bono", entidad_id: id, accion: "cierre_vencidos", datos_despues: { hoy, ...t, ingresoParque: t.valorParque } });
      } catch (e) {
        console.error("[bonos] cierre hecho pero sin auditoría", id, e);
      }
    } catch (e) {
      res.fallidas.push({ entregaId: id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return res;
}

// ------------------------------------------------------------------ Redención (parte 2: taquilla)

export interface RedencionEntrada {
  clienteId: string; anio: number; lote: number; paqueteId: string; cantidad: number;
  /** Día de la redención (hoy en Bogotá). */
  fecha: string;
  ventaId?: string | null; ventaDetalleId?: string | null;
  usuarioId: string;
}

/**
 * Registra una redención dentro de la transacción de la venta. Bloquea las líneas del lote y paquete
 * (FOR UPDATE) para que dos cajas no rediman el mismo saldo a la vez. Rechaza lote vencido o sin saldo.
 * Puede partirse en varias filas si el saldo está repartido en varias entregas del mismo lote.
 */
export interface FilaRedencion { redencionId: string; detalleId: string; cantidad: number; valorParqueUnitario: number; valorRestauranteUnitario: number }

export async function registrarRedencionTx(tx: Tx, r: RedencionEntrada): Promise<Res<{ redencionIds: string[]; valorParque: number; valorRestaurante: number; filas: FilaRedencion[] }>> {
  const lote = await tx.loteBono.findUnique({ where: { anio_numero: { anio: r.anio, numero: r.lote } } });
  if (!lote || lote.cliente_id !== r.clienteId) return { ok: false, error: `El lote ${r.lote} de ${r.anio} no es de esa empresa.` };
  // Orden de bloqueo: entregas del lote y luego las líneas (igual que cierre y anulación).
  await tx.$queryRaw`SELECT id FROM entregas_bono WHERE lote_id = ${lote.id} ORDER BY id FOR UPDATE`;
  const ids = await tx.$queryRaw<{ id: string }[]>`
    SELECT d.id FROM entregas_bono_detalle d JOIN entregas_bono e ON e.id = d.entrega_id
    WHERE e.lote_id = ${lote.id} AND d.paquete_id = ${r.paqueteId}
    ORDER BY d.id FOR UPDATE OF d`;
  // Se leen DESPUÉS de los bloqueos: estado, cierre y vencimiento actualizados.
  const lineas = await tx.entregaBonoDetalle.findMany({
    where: { id: { in: ids.map((x) => x.id) } },
    include: { entrega: { select: { fecha_entrega: true, vence: true, cerrada_en: true, estado: true } }, redenciones: { select: { cantidad: true, anulada: true } }, vencimiento: { select: { cantidad: true } }, _count: { select: { bonos_qr: true } } },
  });
  // Una línea con QR se redime solo escaneando: por lote su saldo no cuenta.
  if (lineas.length && lineas.every((l) => l._count.bonos_qr > 0)) return { ok: false, error: "Esos bonos tienen QR: se redimen escaneando el código de cada uno." };
  const v = validarRedencion(r.cantidad, lineas.map((l) => ({
    id: l.id, fechaEntrega: dia(l.entrega.fecha_entrega), vence: dia(l.entrega.vence), anulada: l.entrega.estado !== "activa",
    saldo: l.entrega.cerrada_en || l._count.bonos_qr > 0 ? 0 : saldoLinea({ cantidad: l.cantidad, redimido: cantidadActiva(l.redenciones), vencido: l.vencimiento?.cantidad ?? 0 }),
  })), r.fecha);
  if (!v.ok) return v;
  const out = { redencionIds: [] as string[], valorParque: 0, valorRestaurante: 0, filas: [] as FilaRedencion[] };
  for (const a of v.datos) {
    const l = lineas.find((x) => x.id === a.detalleId)!;
    const vp = a.cantidad * l.valor_parque, vr = a.cantidad * l.valor_restaurante;
    const red = await tx.redencionBono.create({
      data: { detalle_id: l.id, fecha: aFecha(r.fecha), cantidad: a.cantidad, valor_parque: vp, valor_restaurante: vr, venta_id: r.ventaId ?? null, venta_detalle_id: r.ventaDetalleId ?? null, creado_por: r.usuarioId },
    });
    out.redencionIds.push(red.id); out.valorParque += vp; out.valorRestaurante += vr;
    out.filas.push({ redencionId: red.id, detalleId: l.id, cantidad: a.cantidad, valorParqueUnitario: l.valor_parque, valorRestauranteUnitario: l.valor_restaurante });
  }
  return { ok: true, datos: out };
}

/** Redención anulada de una venta, con lo necesario para volver a tomarla en una corrección. */
export interface RedencionAnulada {
  detalleId: string; entregaId: string; clienteId: string; anio: number; lote: number; paqueteId: string;
  fechaEntrega: string; cantidad: number; fecha: string; valorParqueUnitario: number; valorRestauranteUnitario: number;
  /** Si se redimió escaneando: solo lo retoma ese mismo QR (ver redimirQrsTx). */
  bonoQrId: string | null;
}

/**
 * Anula las redenciones activas de una venta. Bloquea primero sus entregas y luego las líneas (el mismo
 * orden que redención, cierre y anulación de entregas) y lee DESPUÉS del bloqueo. No decide qué pasa
 * con el saldo devuelto: eso lo hace `revencerLineasTx` (o lo deja así quien llama).
 */
export async function anularRedencionesConDetalleTx(tx: Tx, ventaId: string, motivo: string, usuarioId: string): Promise<RedencionAnulada[]> {
  const previas = await tx.redencionBono.findMany({ where: { venta_id: ventaId, anulada: false }, select: { detalle: { select: { entrega_id: true } } } });
  if (!previas.length) return [];
  const entregas = [...new Set(previas.map((p) => p.detalle.entrega_id))].sort();
  await tx.$queryRaw`SELECT id FROM entregas_bono WHERE id = ANY(${entregas}) ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM entregas_bono_detalle WHERE entrega_id = ANY(${entregas}) ORDER BY id FOR UPDATE`;
  const rs = await tx.redencionBono.findMany({
    where: { venta_id: ventaId, anulada: false },
    include: { detalle: { select: { id: true, paquete_id: true, valor_parque: true, valor_restaurante: true, entrega: { select: { id: true, fecha_entrega: true, lote: { select: { cliente_id: true, anio: true, numero: true } } } } } } },
  });
  if (!rs.length) return [];
  await tx.redencionBono.updateMany({
    where: { id: { in: rs.map((r) => r.id) }, anulada: false },
    data: { anulada: true, motivo_anulacion: motivo.trim(), anulado_por: usuarioId, anulado_en: new Date(), actualizado_por: usuarioId },
  });
  return rs.map((r) => ({
    detalleId: r.detalle_id, entregaId: r.detalle.entrega.id, clienteId: r.detalle.entrega.lote.cliente_id, anio: r.detalle.entrega.lote.anio,
    lote: r.detalle.entrega.lote.numero, paqueteId: r.detalle.paquete_id, fechaEntrega: dia(r.detalle.entrega.fecha_entrega), cantidad: r.cantidad, fecha: dia(r.fecha),
    valorParqueUnitario: r.detalle.valor_parque, valorRestauranteUnitario: r.detalle.valor_restaurante, bonoQrId: r.bono_qr_id,
  }));
}

/**
 * Líneas de entregas YA CERRADAS por vencimiento que quedaron con saldo (porque se anuló una redención
 * después del cierre): ese saldo ya no se puede redimir ni se volvería a cerrar, así que pasa a vencido
 * (ingreso del parque) en su `VencimientoBono` (se crea o se le suma), con fecha = vence de la entrega.
 * Las entregas vencidas pero aún sin cerrar no se tocan: el cierre se lleva ese saldo como siempre.
 * Quien llama ya tiene bloqueadas las entregas y líneas. Devuelve cuántos bonos pasaron a vencidos.
 */
export async function revencerLineasTx(tx: Tx, detalleIds: string[], usuarioId: string): Promise<number> {
  if (!detalleIds.length) return 0;
  const ls = await tx.entregaBonoDetalle.findMany({
    where: { id: { in: [...new Set(detalleIds)] } },
    include: { entrega: { select: { estado: true, cerrada_en: true, vence: true } }, redenciones: { select: { cantidad: true, anulada: true } }, vencimiento: true },
  });
  let total = 0;
  for (const l of ls) {
    const c = cantidadARevencer({ cerrada: !!l.entrega.cerrada_en, anulada: l.entrega.estado !== "activa", cantidad: l.cantidad, redimido: cantidadActiva(l.redenciones), vencido: l.vencimiento?.cantidad ?? 0 });
    if (c <= 0) continue;
    if (l.vencimiento) {
      await tx.vencimientoBono.update({
        where: { id: l.vencimiento.id },
        data: { cantidad: { increment: c }, valor_parque: { increment: c * l.valor_parque }, valor_restaurante: { increment: c * l.valor_restaurante }, actualizado_por: usuarioId },
      });
    } else {
      await tx.vencimientoBono.create({
        data: { detalle_id: l.id, fecha: l.entrega.vence, cantidad: c, valor_parque: c * l.valor_parque, valor_restaurante: c * l.valor_restaurante, creado_por: usuarioId },
      });
    }
    total += c;
  }
  return total;
}

/**
 * Al anular una venta de taquilla, sus redenciones se anulan: el saldo vuelve al lote si la entrega sigue
 * abierta, o pasa a vencido (ingreso) si ya se cerró por vencimiento. Devuelve cuántas filas anuló.
 */
export async function anularRedencionesVentaTx(tx: Tx, ventaId: string, motivo: string, usuarioId: string): Promise<number> {
  const rs = await anularRedencionesConDetalleTx(tx, ventaId, motivo, usuarioId);
  await revencerLineasTx(tx, rs.map((r) => r.detalleId), usuarioId);
  return rs.length;
}

/**
 * Corrección: la venta nueva vuelve a tomar (hasta `cantidad`) los MISMOS bonos que redimió la original
 * de ese lote y paquete, con la fecha de la redención original. Así una corrección hecha después del
 * vencimiento no choca con "lote vencido" ni cuenta como redención nueva. `pool` se consume.
 */
export async function retomarRedencionesTx(tx: Tx, pool: RedencionAnulada[], b: { clienteId: string; anio: number; lote: number; paqueteId: string; cantidad: number }, usuarioId: string): Promise<{ tomado: number; filas: FilaRedencion[] }> {
  const aplic = repartirRetoma(b, pool.map((p) => (p.bonoQrId ? { ...p, cantidad: 0 } : p)));
  const filas: FilaRedencion[] = [];
  for (const a of aplic) {
    const o = pool[a.indice];
    o.cantidad -= a.cantidad;
    const red = await tx.redencionBono.create({
      data: {
        detalle_id: o.detalleId, fecha: aFecha(o.fecha), cantidad: a.cantidad, valor_parque: a.cantidad * o.valorParqueUnitario,
        valor_restaurante: a.cantidad * o.valorRestauranteUnitario, creado_por: usuarioId,
      },
    });
    filas.push({ redencionId: red.id, detalleId: o.detalleId, cantidad: a.cantidad, valorParqueUnitario: o.valorParqueUnitario, valorRestauranteUnitario: o.valorRestauranteUnitario });
  }
  return { tomado: filas.reduce((t, f) => t + f.cantidad, 0), filas };
}

// ------------------------------------------------------------------ Consultas

export interface FiltroBonos { clienteId?: string; anio?: number; lote?: number; paqueteId?: string; incluirAnuladas?: boolean }

export interface LineaBonoVista {
  detalleId: string; entregaId: string; entregaNumero: number; loteId: string; anio: number; lote: number;
  clienteId: string; cliente: string; nit: string | null; paqueteId: string; paquete: string; descripcion: string | null;
  fechaEntrega: string; vence: string; cerrada: boolean; anulada: boolean;
  cantidad: number; redimido: number; vencido: number; saldo: number;
  /** Unitarios de la línea (foto del día de la entrega). */
  valorParque: number; valorRestaurante: number;
  /** Descuento de parque por bono, ya restado de `valorParque`; `descuentoPorcentaje` si se escribió en %. */
  descuentoParque: number; descuentoPorcentaje: number | null;
  /** QR creados para la línea (0 = se redime por lote). */
  qrs: number;
  estado: EstadoBono;
}

export async function lineasBonos(hoy: string, f: FiltroBonos = {}): Promise<LineaBonoVista[]> {
  const ds = await prisma.entregaBonoDetalle.findMany({
    where: {
      ...(f.paqueteId ? { paquete_id: f.paqueteId } : {}),
      entrega: {
        ...(f.incluirAnuladas ? {} : { estado: "activa" as const }),
        lote: { ...(f.clienteId ? { cliente_id: f.clienteId } : {}), ...(f.anio ? { anio: f.anio } : {}), ...(f.lote !== undefined ? { numero: f.lote } : {}) },
      },
    },
    include: {
      paquete: { select: { nombre: true, orden: true } },
      entrega: { include: { lote: { include: { cliente: { select: { nombre: true, nit: true } } } } } },
      redenciones: { select: { cantidad: true, anulada: true } },
      vencimiento: { select: { cantidad: true } },
      _count: { select: { bonos_qr: true } },
    },
  });
  return ds.map((d) => {
    const e = d.entrega, lo = e.lote;
    const base = { cantidad: d.cantidad, redimido: cantidadActiva(d.redenciones), vencido: d.vencimiento?.cantidad ?? 0, vence: dia(e.vence), anulada: e.estado === "anulada" };
    return {
      detalleId: d.id, entregaId: e.id, entregaNumero: e.numero, loteId: lo.id, anio: lo.anio, lote: lo.numero,
      clienteId: lo.cliente_id, cliente: lo.cliente.nombre, nit: lo.cliente.nit, paqueteId: d.paquete_id, paquete: d.paquete.nombre, descripcion: d.descripcion,
      fechaEntrega: dia(e.fecha_entrega), vence: base.vence, cerrada: !!e.cerrada_en, anulada: base.anulada,
      cantidad: d.cantidad, redimido: base.redimido, vencido: base.vencido, saldo: base.anulada ? 0 : saldoLinea(base),
      valorParque: d.valor_parque, valorRestaurante: d.valor_restaurante, descuentoParque: d.descuento_parque, descuentoPorcentaje: d.descuento_porcentaje, qrs: d._count.bonos_qr, estado: estadoLinea(base, hoy),
    };
  }).sort((a, b) => b.anio - a.anio || a.lote - b.lote || a.fechaEntrega.localeCompare(b.fechaEntrega) || a.paquete.localeCompare(b.paquete));
}

const aValorada = (l: LineaBonoVista) => ({ cantidad: l.cantidad, redimido: l.redimido, vencido: l.vencido, vence: l.vence, anulada: l.anulada, valorParque: l.valorParque, valorRestaurante: l.valorRestaurante });

/** Estado de un grupo de líneas (lote, empresa): suma cantidades y toma el vencimiento más lejano. */
function estadoGrupo(ls: LineaBonoVista[], hoy: string): EstadoBono {
  const activas = ls.filter((l) => !l.anulada);
  if (activas.length === 0) return "anulado";
  const s = (k: "cantidad" | "redimido" | "vencido") => activas.reduce((t, l) => t + l[k], 0);
  return estadoLinea({ cantidad: s("cantidad"), redimido: s("redimido"), vencido: s("vencido"), vence: activas.map((l) => l.vence).sort().at(-1)! }, hoy);
}

export interface GrupoBonos { totales: Totales; estado: EstadoBono }

/** Tablero: totales generales, por empresa, por lote y por paquete. */
export async function resumenBonos(hoy: string, f: FiltroBonos = {}) {
  const lineas = await lineasBonos(hoy, f);
  const agrupar = <K extends string>(clave: (l: LineaBonoVista) => K) => {
    const m = new Map<K, LineaBonoVista[]>();
    for (const l of lineas) { const k = clave(l); if (!m.has(k)) m.set(k, []); m.get(k)!.push(l); }
    return m;
  };
  const porEmpresa = [...agrupar((l) => l.clienteId)].map(([clienteId, ls]) => ({
    clienteId, cliente: ls[0].cliente, nit: ls[0].nit, lotes: new Set(ls.map((l) => l.loteId)).size, totales: totalizar(ls.map(aValorada), hoy), estado: estadoGrupo(ls, hoy),
  })).sort((a, b) => b.totales.saldo - a.totales.saldo || a.cliente.localeCompare(b.cliente));
  const porLote = [...agrupar((l) => l.loteId)].map(([loteId, ls]) => ({
    loteId, anio: ls[0].anio, lote: ls[0].lote, clienteId: ls[0].clienteId, cliente: ls[0].cliente, entregas: new Set(ls.map((l) => l.entregaId)).size,
    vence: ls.map((l) => l.vence).sort().at(-1)!, totales: totalizar(ls.map(aValorada), hoy), estado: estadoGrupo(ls, hoy),
  })).sort((a, b) => b.anio - a.anio || a.lote - b.lote);
  const porPaquete = [...agrupar((l) => l.paqueteId)].map(([paqueteId, ls]) => ({ paqueteId, paquete: ls[0].paquete, totales: totalizar(ls.map(aValorada), hoy) }))
    .sort((a, b) => b.totales.entregado - a.totales.entregado);
  const porEstado = Object.fromEntries((["vigente", "por_vencer", "vencido", "agotado", "anulado"] as EstadoBono[]).map((e) => {
    const ls = lineas.filter((l) => l.estado === e);
    return [e, { lineas: ls.length, saldo: ls.reduce((t, l) => t + l.saldo, 0) }];
  })) as Record<EstadoBono, { lineas: number; saldo: number }>;
  return { totales: totalizar(lineas.map(aValorada), hoy), porEmpresa, porLote, porPaquete, porEstado, lineas };
}

/** Detalle de un lote: entregas con sus líneas y cada redención. null si no existe. */
export async function consultaLote(anio: number, numero: number, hoy: string) {
  const lote = await prisma.loteBono.findUnique({
    where: { anio_numero: { anio, numero } },
    include: {
      cliente: { select: { id: true, nombre: true, nit: true, email: true } },
      entregas: {
        orderBy: { fecha_entrega: "asc" },
        include: {
          cuenta_cobrar: { select: { id: true, numero: true, estado: true, valor: true } },
          detalle: {
            include: {
              paquete: { select: { nombre: true } },
              vencimiento: true,
              redenciones: { orderBy: { fecha: "asc" }, include: { venta: { select: { numero_venta: true, creado_en: true } } } },
            },
          },
        },
      },
    },
  });
  if (!lote) return null;
  const lineas = await lineasBonos(hoy, { anio, lote: numero, incluirAnuladas: true });
  return {
    id: lote.id, anio: lote.anio, numero: lote.numero, cliente: lote.cliente, observaciones: lote.observaciones,
    totales: totalizar(lineas.map(aValorada), hoy), estado: estadoGrupo(lineas, hoy), lineas,
    entregas: lote.entregas.map((e) => ({
      id: e.id, numero: e.numero, fechaEntrega: dia(e.fecha_entrega), vence: dia(e.vence), motivoVence: e.motivo_vence, observaciones: e.observaciones,
      estado: e.estado, motivoAnulacion: e.motivo_anulacion, cerrada: !!e.cerrada_en, cantidad: e.cantidad_total, totalParque: e.total_parque, totalRestaurante: e.total_restaurante,
      cuentaCobrar: e.cuenta_cobrar, qrEnviadoA: e.qr_enviado_a, qrEnviadoEn: e.qr_enviado_en ? fechaBogota(e.qr_enviado_en) : null,
      redenciones: e.detalle.flatMap((d) => d.redenciones.map((x) => ({
        id: x.id, detalleId: d.id, paquete: d.paquete.nombre, fecha: dia(x.fecha), cantidad: x.cantidad, valorParque: x.valor_parque, valorRestaurante: x.valor_restaurante,
        ventaNumero: x.venta?.numero_venta ?? null, ventaId: x.venta_id, ventaFecha: x.venta ? fechaBogota(x.venta.creado_en) : null,
        anulada: x.anulada, motivoAnulacion: x.motivo_anulacion,
      }))),
    })),
  };
}

export interface SaldoRedimible {
  clienteId: string; cliente: string; nit: string | null; anio: number; lote: number; paqueteId: string; paquete: string; saldo: number; vence: string;
  /** Líneas de entrega con saldo, de la más vieja a la más nueva (el servidor redime en ese orden). */
  lineas: { detalleId: string; fechaEntrega: string; vence: string; saldo: number; valorParque: number; retoma: number }[];
}

/**
 * Para la taquilla (parte 2): lotes y paquetes que se pueden redimir hoy, con su saldo.
 * `devolver` suma saldo de vuelta (detalleId → cantidad): en una corrección, lo que redimió la venta
 * original vuelve a estar disponible para la venta nueva.
 */
export async function saldosRedimibles(hoy: string, clienteId?: string, devolver?: Map<string, number>): Promise<SaldoRedimible[]> {
  // Lo que devuelve una corrección se puede volver a tomar aunque la entrega ya esté vencida o cerrada
  // (se retoma con la fecha original); el resto del saldo solo si la entrega sigue vigente.
  const ls = (await lineasBonos(hoy, { clienteId }))
    .map((l) => {
      const retoma = !l.anulada ? devolver?.get(l.detalleId) ?? 0 : 0;
      const normal = l.qrs === 0 && !l.cerrada && !estaVencida(l.vence, hoy) ? l.saldo : 0;
      return { ...l, saldo: normal + retoma, retoma };
    })
    .filter((l) => l.saldo > 0);
  const m = new Map<string, SaldoRedimible>();
  for (const l of ls) {
    const k = `${l.loteId}|${l.paqueteId}`;
    const linea = { detalleId: l.detalleId, fechaEntrega: l.fechaEntrega, vence: l.vence, saldo: l.saldo, valorParque: l.valorParque, retoma: l.retoma };
    const x = m.get(k);
    if (x) { x.saldo += l.saldo; if (l.vence > x.vence) x.vence = l.vence; x.lineas.push(linea); }
    else m.set(k, { clienteId: l.clienteId, cliente: l.cliente, nit: l.nit, anio: l.anio, lote: l.lote, paqueteId: l.paqueteId, paquete: l.paquete, saldo: l.saldo, vence: l.vence, lineas: [linea] });
  }
  for (const x of m.values()) x.lineas.sort((a, b) => a.fechaEntrega.localeCompare(b.fechaEntrega) || a.vence.localeCompare(b.vence));
  return [...m.values()].sort((a, b) => a.cliente.localeCompare(b.cliente) || a.lote - b.lote || a.paquete.localeCompare(b.paquete));
}

/**
 * Ingreso por bonos vencidos sin redimir, por empresa, con fecha de vencimiento entre `desde` y `hasta`.
 * Ingreso = SOLO parque (`ingresoParque`); `restauranteInformativo` no es ingreso del parque.
 * Solo cuentan entregas activas.
 */
export async function ingresosPorVencimiento(desde: string, hasta: string) {
  const vs = await prisma.vencimientoBono.findMany({
    where: { fecha: { gte: aFecha(desde), lte: aFecha(hasta) }, detalle: { entrega: { estado: "activa" } } },
    include: { detalle: { include: { entrega: { select: { estado: true, lote: { select: { cliente: { select: { id: true, nombre: true } } } } } } } } },
  });
  const m = new Map<string, { clienteId: string; cliente: string; filas: { cantidad: number; valorParque: number; valorRestaurante: number; anulada: boolean }[] }>();
  for (const v of vs) {
    const c = v.detalle.entrega.lote.cliente;
    const x = m.get(c.id) ?? { clienteId: c.id, cliente: c.nombre, filas: [] };
    x.filas.push({ cantidad: v.cantidad, valorParque: v.valor_parque, valorRestaurante: v.valor_restaurante, anulada: v.detalle.entrega.estado !== "activa" });
    m.set(c.id, x);
  }
  const porEmpresa = [...m.values()].map((x) => ({ clienteId: x.clienteId, cliente: x.cliente, ...ingresoVencidos(x.filas) }))
    .sort((a, b) => b.ingresoParque - a.ingresoParque || a.cliente.localeCompare(b.cliente));
  return { porEmpresa, total: ingresoVencidos([...m.values()].flatMap((x) => x.filas)) };
}
