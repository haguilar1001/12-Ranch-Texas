import { prisma } from "@/lib/db";
import { FUENTES_ACTIVIDAD, MODULO_CAMBIO, MODULO_INGRESO, type FilaActividad } from "./actividad";

// Consulta de actividad por usuario, módulo y día entre dos instantes [desde, hasta).
// Las tablas salen de una lista fija (FUENTES_ACTIVIDAD), nunca de lo que escribe el usuario.
// Las fechas se guardan en UTC y el día se cuenta en hora de Bogotá.

const DIA = `(creado_en AT TIME ZONE 'UTC' AT TIME ZONE 'America/Bogota')::date`;

export async function actividadEntre(desde: Date, hasta: Date): Promise<FilaActividad[]> {
  const partes = FUENTES_ACTIVIDAD.map(([tabla, modulo]) =>
    `SELECT creado_por AS u, '${modulo.replace(/'/g, "''")}' AS m, ${DIA}::text AS d, count(*)::int AS n
       FROM "${tabla}" WHERE creado_en >= $1 AND creado_en < $2 GROUP BY 1, 3`);
  // Auditoría: los ingresos a la app y los cambios (editar, anular, cerrar…). "crear" y "abrir" no,
  // porque ese registro ya se cuenta en su propia tabla.
  partes.push(`SELECT usuario_id AS u, CASE WHEN accion = 'ingreso' THEN '${MODULO_INGRESO}' ELSE '${MODULO_CAMBIO}' END AS m,
       ${DIA}::text AS d, count(*)::int AS n
       FROM "log_auditoria" WHERE creado_en >= $1 AND creado_en < $2 AND accion NOT IN ('crear', 'abrir') GROUP BY 1, 2, 3`);
  return prisma.$queryRawUnsafe<FilaActividad[]>(partes.join("\nUNION ALL\n"), desde, hasta);
}

/** Último día (Bogotá, aaaa-mm-dd) en que cada usuario hizo algo en la app, de toda la historia. */
export async function ultimoUsoPorUsuario(): Promise<Map<string, string>> {
  const partes = FUENTES_ACTIVIDAD.map(([tabla]) => `SELECT creado_por AS u, max(${DIA})::text AS d FROM "${tabla}" WHERE creado_por IS NOT NULL GROUP BY 1`);
  partes.push(`SELECT usuario_id AS u, max(${DIA})::text AS d FROM "log_auditoria" WHERE usuario_id IS NOT NULL GROUP BY 1`);
  const filas = await prisma.$queryRawUnsafe<{ u: string; d: string }[]>(partes.join("\nUNION ALL\n"));
  const m = new Map<string, string>();
  for (const f of filas) if (!m.has(f.u) || f.d > m.get(f.u)!) m.set(f.u, f.d);
  return m;
}
