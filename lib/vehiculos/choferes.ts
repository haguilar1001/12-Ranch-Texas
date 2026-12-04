import type { Prisma } from "@prisma/client";

// Quién es CHOFER: el usuario de nivel "chofer" o el que tiene «Mis viajes» marcado en su perfil
// y no aprueba solicitudes (el que aprueba asigna choferes, no maneja). Con perfiles, el nivel se
// sube solo según las opciones marcadas, así que el nivel por sí solo ya no dice quién maneja.

export const RUTA_MIS_VIAJES = "/vehiculos/mis-viajes";
export const RUTA_APROBAR = "/vehiculos/aprobar";

export const whereChoferes: Prisma.UsuarioWhereInput = {
  activo: true,
  OR: [
    { rol: "chofer" },
    { perfil: { activo: true, opciones: { has: RUTA_MIS_VIAJES }, NOT: { opciones: { has: RUTA_APROBAR } } } },
  ],
};

export function esChofer(u: { activo: boolean; rol: string; perfil?: { activo: boolean; opciones: string[] } | null }): boolean {
  if (!u.activo) return false;
  if (u.rol === "chofer") return true;
  const p = u.perfil;
  return !!p && p.activo && p.opciones.includes(RUTA_MIS_VIAJES) && !p.opciones.includes(RUTA_APROBAR);
}
