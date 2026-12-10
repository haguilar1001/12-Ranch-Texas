import { prisma, type Tx } from "@/lib/db";
import { abrirZipFactura, leerXmlFactura, ErrorFactura } from "./xml";
import { leerConIa } from "./ia";
import { alimentoParecido, limpiarNit, normalizar, type FacturaLeida } from "./factura";
import { fechaAMD } from "@/lib/tiempo";

// Cargar una factura: abrirla (ZIP/XML exactos, o foto/PDF con IA), guardarla como soporte y
// cruzarla con lo que ya conoce la app (proveedor por NIT, productos aprendidos, duplicados).

export const urlArchivo = (id: string) => `/admin/facturas/archivo/${id}`;

const esZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b;
const esPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
const IMAGENES = ["image/jpeg", "image/png", "image/webp"];

/** Abre el archivo y lo lee. Devuelve también qué guardar como soporte (el PDF si venía en el ZIP). */
export async function abrirFactura(a: { nombre: string; mime: string; bytes: Uint8Array }): Promise<{ factura: FacturaLeida; soporte: { nombre: string; mime: string; bytes: Uint8Array } }> {
  const { nombre, bytes } = a;
  if (esZip(bytes) || /\.zip$/i.test(nombre)) {
    const z = abrirZipFactura(bytes);
    if (z.xml) {
      const factura = leerXmlFactura(z.xml);
      return { factura, soporte: z.pdf ? { nombre: z.pdf.nombre, mime: "application/pdf", bytes: z.pdf.bytes } : { nombre, mime: "application/zip", bytes } };
    }
    if (z.pdf) return { factura: await leerConIa({ bytes: z.pdf.bytes, mime: "application/pdf" }), soporte: { nombre: z.pdf.nombre, mime: "application/pdf", bytes: z.pdf.bytes } };
    throw new ErrorFactura("El ZIP no trae ni el XML ni el PDF de la factura.");
  }
  if (/\.xml$/i.test(nombre) || a.mime.includes("xml") || new TextDecoder().decode(bytes.slice(0, 200)).trimStart().startsWith("<")) {
    return { factura: leerXmlFactura(new TextDecoder().decode(bytes)), soporte: { nombre, mime: "application/xml", bytes } };
  }
  if (esPdf(bytes)) return { factura: await leerConIa({ bytes, mime: "application/pdf" }), soporte: { nombre, mime: "application/pdf", bytes } };
  if (IMAGENES.includes(a.mime)) return { factura: await leerConIa({ bytes, mime: a.mime }), soporte: { nombre, mime: a.mime, bytes } };
  throw new ErrorFactura("Sube el ZIP o XML de la factura electrónica, un PDF o una foto (JPG o PNG).");
}

export interface SugerenciaLinea {
  /** Qué es la línea: alimento (kardex de alimentos), insumo (medicamentos e insumos de la granja) u otro gasto. */
  tipo: "alimento" | "insumo" | "otro";
  alimentoId: string | null;
  insumoId: string | null;
  factor: number;
  por: "aprendido" | "parecido" | null;
}
export interface ResultadoLectura {
  archivoId: string;
  factura: FacturaLeida;
  proveedor: { id: string; nombre: string } | null;
  duplicada: string | null;
  lineas: SugerenciaLinea[];
  rubroId: string | null;
}

const numeroIgual = (a: string | null, b: string | null) => !!a && !!b && a.replace(/[\s-]/g, "").toUpperCase() === b.replace(/[\s-]/g, "").toUpperCase();

/** Guarda el soporte y cruza la factura con proveedores, alimentos aprendidos y duplicados. */
export async function registrarLectura(
  a: { nombre: string; mime: string; bytes: Uint8Array },
  usuarioId: string,
): Promise<ResultadoLectura> {
  const { factura, soporte } = await abrirFactura(a);
  const nit = factura.proveedor.nit;

  const [proveedores, alimentos, insumos, equivalencias] = await Promise.all([
    prisma.proveedor.findMany({ where: { activo: true }, select: { id: true, nombre: true, nit_cedula: true } }),
    prisma.alimento.findMany({ where: { activo: true }, select: { id: true, nombre: true } }),
    prisma.insumoGranja.findMany({ where: { activo: true }, select: { id: true, nombre: true } }),
    nit ? prisma.equivalenciaFactura.findMany({ where: { proveedor_nit: nit } }) : Promise.resolve([]),
  ]);
  const proveedor =
    (nit ? proveedores.find((p) => limpiarNit(p.nit_cedula) === nit) : undefined) ??
    proveedores.find((p) => normalizar(p.nombre) === normalizar(factura.proveedor.nombre)) ??
    null;

  // ¿Ya está registrada? (mismo número de factura del mismo proveedor)
  let duplicada: string | null = null;
  if (proveedor && factura.numero) {
    const [gastos, compras] = await Promise.all([
      prisma.gasto.findMany({ where: { proveedor_id: proveedor.id, estado: { not: "anulado" }, numero_factura: { not: null } }, select: { numero_factura: true, fecha_gasto: true } }),
      prisma.compraAlimento.findMany({ where: { proveedor_id: proveedor.id, estado: { not: "anulada" }, numero_factura: { not: null } }, select: { numero_factura: true, fecha_compra: true } }),
    ]);
    const g = gastos.find((x) => numeroIgual(x.numero_factura, factura.numero));
    const c = compras.find((x) => numeroIgual(x.numero_factura, factura.numero));
    if (c) duplicada = `La factura ${factura.numero} ya está registrada como compra de alimento del ${fechaAMD(c.fecha_compra.toISOString().slice(0, 10))}.`;
    else if (g) duplicada = `La factura ${factura.numero} ya está registrada como egreso del ${fechaAMD(g.fecha_gasto.toISOString().slice(0, 10))}.`;
  }

  const eqDe = new Map(equivalencias.map((e) => [e.descripcion, e]));
  const lineas: SugerenciaLinea[] = factura.lineas.map((l) => {
    const e = eqDe.get(normalizar(l.descripcion));
    if (e) {
      const alimentoId = e.alimento_id && alimentos.some((x) => x.id === e.alimento_id) ? e.alimento_id : null;
      const insumoId = e.insumo_id && insumos.some((x) => x.id === e.insumo_id) ? e.insumo_id : null;
      const tipo = e.insumo_id ? "insumo" : e.excluir ? "otro" : "alimento";
      return { tipo, alimentoId, insumoId, factor: e.factor, por: "aprendido" };
    }
    const a = alimentoParecido(l.descripcion, alimentos);
    if (a) return { tipo: "alimento", alimentoId: a.id, insumoId: null, factor: 1, por: "parecido" };
    const i = alimentoParecido(l.descripcion, insumos);
    if (i) return { tipo: "insumo", alimentoId: null, insumoId: i.id, factor: 1, por: "parecido" };
    return { tipo: "alimento", alimentoId: null, insumoId: null, factor: 1, por: null };
  });

  const ultimo = proveedor
    ? await prisma.gasto.findFirst({ where: { proveedor_id: proveedor.id, estado: { not: "anulado" } }, orderBy: { fecha_gasto: "desc" }, select: { rubro_gasto_id: true } })
    : null;

  const arch = await prisma.facturaArchivo.create({
    data: {
      nombre: soporte.nombre.slice(0, 200), mime: soporte.mime, tamano: soporte.bytes.length, contenido: Buffer.from(soporte.bytes),
      fuente: factura.fuente, proveedor_nit: nit, numero: factura.numero, total: factura.total,
      datos: JSON.parse(JSON.stringify(factura)), creado_por: usuarioId,
    },
  });

  return { archivoId: arch.id, factura, proveedor: proveedor ? { id: proveedor.id, nombre: proveedor.nombre } : null, duplicada, lineas, rubroId: ultimo?.rubro_gasto_id ?? null };
}

/** Aprende qué es cada producto de la factura (para la próxima del mismo proveedor). */
export async function aprenderEquivalenciasTx(
  tx: Tx,
  nit: string | null,
  lineas: { descripcion: string; alimento_id: string | null; insumo_id: string | null; factor: number; excluir: boolean }[],
  usuarioId: string,
) {
  if (!nit) return;
  for (const l of lineas) {
    const descripcion = normalizar(l.descripcion);
    if (!descripcion) continue;
    const datos = { alimento_id: l.excluir ? null : l.alimento_id, insumo_id: l.excluir ? null : l.insumo_id, factor: l.factor > 0 ? l.factor : 1, excluir: l.excluir };
    await tx.equivalenciaFactura.upsert({
      where: { proveedor_nit_descripcion: { proveedor_nit: nit, descripcion } },
      create: { proveedor_nit: nit, descripcion, ...datos, creado_por: usuarioId },
      update: { ...datos, actualizado_por: usuarioId },
    });
  }
}
