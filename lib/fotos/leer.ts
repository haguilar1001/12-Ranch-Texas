// Fotos que llegan en un FormData (campo "fotos"), ya comprimidas en el celular por FotosEvidencia.
// Valida tipo, tamaño y cantidad antes de guardarlas en la base.

export const MIME_FOTO = new Set(["image/jpeg", "image/png", "image/webp"]);
export const MAX_BYTES_FOTO = 1.5 * 1024 * 1024;

export type FotoLeida = { mime: string; tamano: number; contenido: Uint8Array<ArrayBuffer>; creado_por: string };

export async function leerFotosForm(form: FormData, usuario: string, max: number): Promise<FotoLeida[] | string> {
  const archivos = form.getAll("fotos").filter((f): f is File => f instanceof File && f.size > 0);
  if (archivos.length > max) return `Máximo ${max} fotos.`;
  const fotos: FotoLeida[] = [];
  for (const f of archivos) {
    if (!MIME_FOTO.has(f.type)) return "Las fotos deben ser JPG, PNG o WEBP.";
    if (f.size > MAX_BYTES_FOTO) return "Una foto pesa demasiado (máximo 1,5 MB).";
    fotos.push({ mime: f.type, tamano: f.size, contenido: new Uint8Array(await f.arrayBuffer()), creado_por: usuario });
  }
  return fotos;
}
