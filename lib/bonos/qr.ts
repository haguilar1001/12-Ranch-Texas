import { createHmac, timingSafeEqual } from "node:crypto";

// QR de un bono empresarial: "RTB" + id (32 hex) + firma (32 hex, HMAC-SHA256 truncado a 128 bits).
//  · Solo letras y números en mayúscula: un lector USB con el teclado en otro idioma cambia "-" y "_".
//  · No sirve como manilla: tiene otro formato y se firma con otro prefijo.
// La firma evita códigos inventados; que no se use dos veces lo controla la base (redenciones_bono).

const PREFIJO = "RTB";

function firmar(hex: string, clave = process.env.QR_HMAC_SECRET): string {
  if (!clave) throw new Error("QR_HMAC_SECRET no está definido en el entorno.");
  return createHmac("sha256", clave).update(`bono-empresarial:${hex}`).digest("hex").slice(0, 32).toUpperCase();
}

export function payloadBono(id: string, clave?: string): string {
  const hex = id.replace(/-/g, "").toUpperCase();
  return PREFIJO + hex + firmar(hex, clave);
}

/** Id del bono si el código es auténtico; null si no es un QR de bono o está alterado. */
export function leerPayloadBono(texto: string, clave?: string): string | null {
  const m = /^RTB([0-9A-F]{32})([0-9A-F]{32})$/.exec(String(texto ?? "").trim().toUpperCase());
  if (!m || !timingSafeEqual(Buffer.from(m[2]), Buffer.from(firmar(m[1], clave)))) return null;
  return m[1].toLowerCase().replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
