import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { puedeEntrar } from "@/lib/perfiles";
import { crearToken, leerToken, type SesionUsuario } from "./session";

export { JERARQUIA, tieneRol, puedeOperarGranja, puedeConducir } from "./roles";

// Helpers de sesión sobre cookie httpOnly (lado servidor).
const COOKIE = "rt_sesion";
const MAX_AGE = 60 * 60 * 8; // 8 horas (jornada)

export async function guardarSesion(sesion: SesionUsuario): Promise<void> {
  const token = await crearToken(sesion);
  const store = await cookies();
  store.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: MAX_AGE,
  });
}

export async function limpiarSesion(): Promise<void> {
  (await cookies()).delete(COOKIE);
}

export interface Sesion extends SesionUsuario {
  /** Opciones del menú que su perfil tiene marcadas (null = sin perfil: manda solo el rol). */
  opciones: string[] | null;
}

/**
 * Sesión del usuario. El nombre, el nivel (rol) y el perfil se leen FRESCOS de la base en cada
 * petición: si el administrador cambia un perfil o desactiva a alguien, aplica de una vez, sin
 * esperar a que se le venza la sesión.
 *
 * Además es la puerta de los perfiles: el middleware le pasa la ruta pedida (x-ruta) y, si esa
 * ruta es de una opción del menú que el perfil no tiene marcada, lo manda a /sin-acceso. Así
 * cubre páginas y server actions (que se envían a la ruta de su página) sin tocar cada una.
 */
export const obtenerSesion = cache(async (): Promise<Sesion | null> => {
  const c = (await cookies()).get(COOKIE);
  if (!c) return null;
  const t = await leerToken(c.value);
  if (!t) return null;
  const u = await prisma.usuario.findUnique({
    where: { id: t.id },
    select: { nombre: true, usuario: true, rol: true, activo: true, perfil: { select: { opciones: true } } },
  });
  if (!u || !u.activo) return null;
  const opciones = u.perfil?.opciones ?? null;
  const ruta = (await headers()).get("x-ruta");
  if (ruta && opciones && !puedeEntrar(ruta, opciones)) redirect(`/sin-acceso?ruta=${encodeURIComponent(ruta)}`);
  return { id: t.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol, opciones };
});
