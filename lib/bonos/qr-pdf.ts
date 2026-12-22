import { readFile } from "node:fs/promises";
import path from "node:path";
import QRCode from "qrcode";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage } from "pdf-lib";

export interface BonoPdf { payload: string; codigo: string; paquete: string; descripcion: string | null }
export interface EntregaPdf { empresa: string; vence: string; bonos: BonoPdf[] }

const ANCHO = 298, ALTO = 420; // A6: cabe en el celular y se imprimen 4 por hoja carta.
const MARRON = rgb(0.21, 0.14, 0.1), GRIS = rgb(0.4, 0.36, 0.32);

/** Quita lo que la fuente estándar del PDF no sabe dibujar (emojis, alfabetos raros); tildes y ñ sí van. */
const limpio = (t: string) => t.normalize("NFC").replace(/[^\x20-\x7E\u00A1-\u00FF]/g, "");

/** PDF con un bono por página: la empresa puede reenviar o imprimir cada uno por separado. */
export async function pdfBonos(e: EntregaPdf): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(limpio(`Bonos Parque Ranch Texas - ${e.empresa}`));
  const [normal, negrita] = [await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold)];
  let logo: PDFImage | null = null;
  try { logo = await pdf.embedPng(await readFile(path.join(process.cwd(), "public", "logo.png"))); } catch { /* sin logo: el bono sirve igual */ }
  const [anio, mes, d] = e.vence.split("-");

  for (const b of e.bonos) {
    const p = pdf.addPage([ANCHO, ALTO]);
    const centrado = (texto: string, y: number, tam: number, f: PDFFont, color = MARRON) => {
      const t = limpio(texto);
      const s = Math.min(tam, (tam * (ANCHO - 32)) / Math.max(1, f.widthOfTextAtSize(t, tam)));
      p.drawText(t, { x: (ANCHO - f.widthOfTextAtSize(t, s)) / 2, y, size: s, font: f, color });
    };
    p.drawRectangle({ x: 8, y: 8, width: ANCHO - 16, height: ALTO - 16, borderColor: MARRON, borderWidth: 1.5 });
    if (logo) { const m = logo.scaleToFit(110, 52); p.drawImage(logo, { x: (ANCHO - m.width) / 2, y: ALTO - 18 - m.height, width: m.width, height: m.height }); }
    else centrado("PARQUE RANCH TEXAS", ALTO - 48, 16, negrita);
    centrado(b.paquete, ALTO - 92, 17, negrita);
    if (b.descripcion) centrado(b.descripcion, ALTO - 106, 9, normal, GRIS);

    // El QR va dibujado como trazos (no como imagen): nítido a cualquier tamaño y liviano.
    const m = QRCode.create(b.payload, { errorCorrectionLevel: "M" }).modules;
    const lado = 184, c = lado / m.size;
    let trazo = "";
    for (let f = 0; f < m.size; f++) for (let k = 0; k < m.size; k++) if (m.get(f, k)) trazo += `M${k} ${f}h1v1h-1z`;
    p.drawSvgPath(trazo, { x: (ANCHO - lado) / 2, y: ALTO - 116, scale: c, color: rgb(0, 0, 0) });

    centrado(`Bono ${b.codigo}`, 98, 13, negrita);
    centrado(e.empresa, 80, 10, normal, GRIS);
    centrado(`Válido hasta el ${d}/${mes}/${anio}`, 62, 11, negrita);
    centrado("Una persona. Se usa una sola vez: no compartas este código.", 42, 8, normal, GRIS);
    centrado("Preséntalo en la taquilla del parque para recibir tu manilla.", 30, 8, normal, GRIS);
  }
  return pdf.save();
}
