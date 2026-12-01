import Anthropic from "@anthropic-ai/sdk";
import * as z from "zod/v4";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { ErrorFactura } from "./xml";
import { limpiarNit, revisarSumas, type FacturaLeida } from "./factura";

// Lectura con IA (Claude) de una factura en FOTO o PDF sin XML. Devuelve lo mismo que el lector
// del XML, pero hay que revisarlo: una foto borrosa puede dar un número mal leído. Necesita la
// variable de entorno ANTHROPIC_API_KEY (Railway → ranch-texas → Variables).

const Esquema = z.object({
  es_factura: z.boolean().describe("true si la imagen es una factura, cuenta de cobro o remisión de compra"),
  proveedor_nombre: z.string().describe("Razón social o nombre de quien VENDE (el emisor), no del comprador"),
  proveedor_nit: z.string().nullable().describe("NIT o cédula del emisor tal como aparece, con dígito de verificación si lo trae"),
  numero: z.string().nullable().describe("Número de la factura con su prefijo, p. ej. FE 813"),
  fecha: z.string().nullable().describe("Fecha de expedición en formato YYYY-MM-DD"),
  vence: z.string().nullable().describe("Fecha de vencimiento en formato YYYY-MM-DD, si aparece"),
  lineas: z.array(z.object({
    descripcion: z.string(),
    codigo: z.string().nullable(),
    cantidad: z.number(),
    unidad: z.string().nullable(),
    valor_unitario: z.number().describe("Valor unitario ANTES de IVA, en pesos"),
    iva: z.number().describe("Valor total del IVA (o impuesto) de la línea, en pesos; 0 si no tiene"),
    total: z.number().describe("Valor total de la línea CON IVA, en pesos"),
  })),
  subtotal: z.number().describe("Total antes de IVA (total bruto)"),
  iva: z.number().describe("Total de IVA e impuestos"),
  total: z.number().describe("Total a pagar"),
  cufe: z.string().nullable(),
  dudas: z.array(z.string()).describe("Lo que no se pudo leer con seguridad (números borrosos, cortados, etc.). Vacío si todo es legible."),
});

const INSTRUCCIONES = `Eres un auxiliar contable en Colombia. Te muestran una factura de compra (de un proveedor a la empresa).
Extrae los datos exactamente como aparecen, sin inventar nada.
- Los números colombianos pueden usar punto o coma como separador de miles o de decimales; interprétalos según el contexto (p. ej. "921,249.00" y "921.249,00" son 921249).
- Los valores van en pesos, como números (sin símbolos). Conserva los decimales si los hay.
- Si un dato no aparece, ponlo en null. Si un número no se lee con seguridad, ponlo igual con tu mejor lectura y explica la duda en "dudas".
- Revisa que las líneas sumen el total; si no cuadra, dilo en "dudas".`;

export const iaDisponible = () => !!process.env.ANTHROPIC_API_KEY;

export async function leerConIa(archivo: { bytes: Uint8Array; mime: string }): Promise<FacturaLeida> {
  if (!iaDisponible()) throw new ErrorFactura("La lectura de fotos no está activa: falta configurar la clave de la IA (ANTHROPIC_API_KEY) en Railway.");
  const data = Buffer.from(archivo.bytes).toString("base64");
  const adjunto: Anthropic.Beta.BetaContentBlockParam =
    archivo.mime === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
      : { type: "image", source: { type: "base64", media_type: archivo.mime as "image/jpeg" | "image/png" | "image/webp", data } };

  const client = new Anthropic();
  let r;
  try {
    r = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(Esquema) },
      system: INSTRUCCIONES,
      messages: [{ role: "user", content: [adjunto, { type: "text", text: "Extrae los datos de esta factura." }] }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new ErrorFactura("La clave de la IA no es válida. Revísala en Railway.");
    if (e instanceof Anthropic.RateLimitError) throw new ErrorFactura("La IA está ocupada. Intenta de nuevo en un minuto.");
    if (e instanceof Anthropic.BadRequestError) throw new ErrorFactura("La IA no pudo abrir el archivo. Prueba con una foto más clara o un PDF.");
    if (e instanceof Anthropic.APIError) throw new ErrorFactura(`La IA respondió con un error (${e.status}). Intenta de nuevo.`);
    throw e;
  }
  if (r.stop_reason === "refusal") throw new ErrorFactura("La IA no quiso leer este archivo.");
  const p = r.parsed_output;
  if (!p) throw new ErrorFactura("La IA no pudo leer la factura. Prueba con una foto más clara.");
  if (!p.es_factura) throw new ErrorFactura("El archivo no parece una factura.");

  const fecha = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  const f: FacturaLeida = {
    fuente: "ia",
    proveedor: { nombre: p.proveedor_nombre.trim(), nit: limpiarNit(p.proveedor_nit) },
    numero: p.numero?.trim() || null,
    fecha: fecha(p.fecha),
    vence: fecha(p.vence),
    lineas: p.lineas.map((l) => ({
      descripcion: l.descripcion.trim(), codigo: l.codigo, cantidad: l.cantidad || 1, unidad: l.unidad,
      valorUnitario: Math.round(l.valor_unitario), iva: Math.round(l.iva), total: Math.round(l.total),
    })),
    subtotal: Math.round(p.subtotal),
    iva: Math.round(p.iva),
    total: Math.round(p.total),
    cufe: p.cufe,
    avisos: [],
  };
  f.avisos = [...p.dudas, ...revisarSumas(f)];
  return f;
}
