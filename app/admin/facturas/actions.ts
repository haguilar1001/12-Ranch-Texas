"use server";

import { obtenerSesion, tieneRol, puedeOperarGranja } from "@/lib/auth/sesion";
import { registrarLectura, type ResultadoLectura } from "@/lib/facturas/leer-bd";
import { ErrorFactura } from "@/lib/facturas/xml";
import { registrarAuditoria } from "@/lib/audit";

const MAX = 9 * 1024 * 1024;

/** Lee una factura subida (ZIP/XML de factura electrónica, PDF o foto) para llenar el formulario. */
export async function leerFactura(fd: FormData): Promise<({ ok: true } & ResultadoLectura) | { ok: false; error: string }> {
  const s = await obtenerSesion();
  if (!s || !(tieneRol(s.rol, "supervisor") || puedeOperarGranja(s.rol))) return { ok: false, error: "No tienes permiso para cargar facturas." };
  const f = fd.get("archivo");
  if (!(f instanceof File) || f.size === 0) return { ok: false, error: "Escoge el archivo de la factura." };
  if (f.size > MAX) return { ok: false, error: "El archivo pesa más de 9 MB." };
  try {
    const r = await registrarLectura({ nombre: f.name, mime: f.type, bytes: new Uint8Array(await f.arrayBuffer()) }, s.id);
    await registrarAuditoria({ usuario_id: s.id, entidad: "factura_archivo", entidad_id: r.archivoId, accion: "cargar", datos_despues: { fuente: r.factura.fuente, numero: r.factura.numero, nit: r.factura.proveedor.nit, total: r.factura.total } });
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof ErrorFactura) return { ok: false, error: e.message };
    console.error("leerFactura", e);
    return { ok: false, error: "No se pudo leer la factura." };
  }
}
