// Uso de la app por usuario: qué registra cada uno (ventas, caja, granja, equipos…), qué cambia o
// anula (auditoría), cuántas veces entra y cuántos días la usa. La parte de cálculo es PURA.

/** Tablas que cuentan como trabajo hecho en la app: [tabla, módulo legible]. */
export const FUENTES_ACTIVIDAD: [string, string][] = [
  ["ventas", "Taquilla · ventas"],
  ["accesos", "Control de acceso · escaneos"],
  ["turnos_caja", "Caja · turnos"],
  ["movimientos_caja", "Caja · ingresos y egresos"],
  ["gastos", "Financiero · gastos"],
  ["ventas_otras", "Financiero · ventas fuera de taquilla"],
  ["registros_alimentacion", "Granja · alimentación"],
  ["compras_alimento", "Granja · compras de alimento"],
  ["movimientos_animal", "Granja · novedades de animales"],
  ["movimientos_producto", "Granja · producción y ventas"],
  ["movimientos_insumo", "Granja · insumos"],
  ["tratamientos", "Granja · tratamientos"],
  ["fumigaciones", "Granja · fumigación"],
  ["movimientos_equipo", "Equipos · novedades"],
  ["mantenimientos_equipo", "Equipos · mantenimiento"],
  ["reportes_falla", "Equipos · reportes de falla"],
  ["solicitudes_vehiculo", "Vehículos · solicitudes"],
];
export const MODULO_INGRESO = "__ingreso";
export const MODULO_CAMBIO = "__cambio";

/** Una fila del conteo: usuario, módulo, día (aaaa-mm-dd, Bogotá) y cuántos registros. */
export interface FilaActividad { u: string | null; m: string; d: string; n: number }
export interface UsuarioInfo { nombre: string; rol: string; ultimo_ingreso: string | null }

export interface ActividadUsuario {
  id: string; nombre: string; rol: string; ultimoIngreso: string | null;
  registros: number; cambios: number; ingresos: number; total: number;
  diasActivos: number; ultimaActividad: string | null;
  porModulo: { modulo: string; n: number }[];
}
export interface ResumenActividad {
  usuarios: ActividadUsuario[];
  totalRegistros: number; totalCambios: number; totalIngresos: number;
  porModulo: { modulo: string; n: number }[];
  porDia: { dia: string; n: number }[];
}

export const ID_SISTEMA = "__sistema";

/**
 * Junta las filas por usuario. Lo que no hizo un usuario de la app (procesos automáticos, cargas
 * por script) queda en un solo renglón "Sistema y cargas automáticas".
 */
export function resumirActividad(filas: FilaActividad[], usuarios: Map<string, UsuarioInfo>): ResumenActividad {
  const porUsuario = new Map<string, { registros: number; cambios: number; ingresos: number; dias: Set<string>; ultima: string | null; mods: Map<string, number> }>();
  const porModulo = new Map<string, number>();
  const porDia = new Map<string, number>();
  let totalRegistros = 0, totalCambios = 0, totalIngresos = 0;

  for (const f of filas) {
    if (!f.n) continue;
    const id = f.u && usuarios.has(f.u) ? f.u : ID_SISTEMA;
    const x = porUsuario.get(id) ?? { registros: 0, cambios: 0, ingresos: 0, dias: new Set<string>(), ultima: null, mods: new Map() };
    if (f.m === MODULO_INGRESO) { x.ingresos += f.n; totalIngresos += f.n; }
    else if (f.m === MODULO_CAMBIO) { x.cambios += f.n; totalCambios += f.n; }
    else {
      x.registros += f.n; totalRegistros += f.n;
      x.mods.set(f.m, (x.mods.get(f.m) ?? 0) + f.n);
      porModulo.set(f.m, (porModulo.get(f.m) ?? 0) + f.n);
    }
    x.dias.add(f.d);
    if (!x.ultima || f.d > x.ultima) x.ultima = f.d;
    if (f.m !== MODULO_INGRESO) porDia.set(f.d, (porDia.get(f.d) ?? 0) + f.n);
    porUsuario.set(id, x);
  }

  const orden = <T extends { n: number }>(a: T, b: T) => b.n - a.n;
  const lista: ActividadUsuario[] = [...porUsuario].map(([id, x]) => {
    const info = usuarios.get(id);
    return {
      id, nombre: info?.nombre ?? "Sistema y cargas automáticas", rol: info?.rol ?? "—", ultimoIngreso: info?.ultimo_ingreso ?? null,
      registros: x.registros, cambios: x.cambios, ingresos: x.ingresos, total: x.registros + x.cambios,
      diasActivos: x.dias.size, ultimaActividad: x.ultima,
      porModulo: [...x.mods].map(([modulo, n]) => ({ modulo, n })).sort(orden),
    };
  });
  // Primero las personas por actividad; el sistema al final.
  lista.sort((a, b) => (a.id === ID_SISTEMA ? 1 : b.id === ID_SISTEMA ? -1 : b.total - a.total || b.diasActivos - a.diasActivos));

  return {
    usuarios: lista, totalRegistros, totalCambios, totalIngresos,
    porModulo: [...porModulo].map(([modulo, n]) => ({ modulo, n })).sort(orden),
    porDia: [...porDia].map(([dia, n]) => ({ dia, n })).sort((a, b) => a.dia.localeCompare(b.dia)),
  };
}

/** Resumen corto de lo que cambió en un evento de auditoría ("estado: anulada · motivo: …"). */
export function resumenCambio(antes: unknown, despues: unknown, max = 4): string {
  const plano = (o: unknown) => (o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null);
  const a = plano(antes), d = plano(despues);
  const valor = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "object" ? JSON.stringify(v).slice(0, 40) : String(v).slice(0, 60));
  if (!d) return "";
  const claves = Object.keys(d).filter((k) => !a || JSON.stringify(a[k]) !== JSON.stringify(d[k]));
  const partes = claves.slice(0, max).map((k) => (a && k in a ? `${k}: ${valor(a[k])} → ${valor(d[k])}` : `${k}: ${valor(d[k])}`));
  return partes.join(" · ") + (claves.length > max ? ` · +${claves.length - max} más` : "");
}

/**
 * Días sin usar la app: desde lo último que hizo (registro, cambio o ingreso) hasta hoy, en días de
 * Bogotá. null si nunca la ha usado. `hoy` y las fechas en aaaa-mm-dd.
 */
export function diasSinUso(hoy: string, ...fechas: (string | null | undefined)[]): number | null {
  const ultima = fechas.filter((f): f is string => !!f).map((f) => f.slice(0, 10)).sort().at(-1);
  if (!ultima) return null;
  return Math.max(0, Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${ultima}T12:00:00Z`)) / 86400000));
}
