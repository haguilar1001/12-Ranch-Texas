import { JERARQUIA } from "./auth/roles";
import { catalogoOpciones, type OpcionCatalogo } from "./menu";

// Perfiles: cada perfil es una lista de opciones del menú marcadas con chulo, más un NIVEL de
// autorización (el rol de siempre: qué puede hacer dentro de una página, p. ej. anular o aprobar).
// PURO para poder probarlo.
//
//  · El menú muestra solo lo marcado.
//  · Entrar a una ruta de una opción NO marcada lleva a /sin-acceso (lo revisa obtenerSesion).
//    Una ruta se asigna a la opción de ruta más larga que la contiene: /admin/cxp/123 es de
//    "Cuentas por pagar". Las rutas que no son de ninguna opción (impresión, API…) siguen
//    dependiendo solo del nivel.
//  · El nivel nunca puede quedar por debajo de lo que piden las opciones marcadas.

export const NIVELES: { value: string; label: string; desc: string }[] = [
  { value: "administrador", label: "Administrador", desc: "Todo, incluidos usuarios, perfiles, tarifas y medios de pago" },
  { value: "supervisor", label: "Supervisor", desc: "Anula, reimprime, reabre cajas, autoriza cortesías, registra y paga egresos" },
  { value: "cajero", label: "Cajero", desc: "Vende y cierra su caja" },
  { value: "control_acceso", label: "Control de acceso", desc: "Escanea manillas en puerta y atracciones" },
  { value: "consulta", label: "Consulta", desc: "Ve tableros y reportes, sin modificar" },
  { value: "granja", label: "Granja", desc: "Opera el módulo de animales y granja" },
  { value: "chofer", label: "Chofer", desc: "Cierra sus viajes de vehículo" },
];

const ruta = (href: string) => href.split("?")[0];

let _opciones: OpcionCatalogo[] | null = null;
function todas(): OpcionCatalogo[] {
  return (_opciones ??= catalogoOpciones().flatMap((s) => s.grupos.flatMap((g) => g.opciones)));
}

/** Todas las opciones que se pueden marcar (hrefs). */
export const hrefsCatalogo = () => todas().map((o) => o.href);

/** Opción (ruta) del menú a la que pertenece una URL: la de ruta más larga que la contiene. */
export function rutaDeOpcion(path: string): string | null {
  let mejor: string | null = null;
  for (const o of todas()) {
    const r = ruta(o.href);
    if ((path === r || path.startsWith(r + "/")) && (!mejor || r.length > mejor.length)) mejor = r;
  }
  return mejor;
}

/** ¿Un perfil con estas opciones marcadas puede entrar a la ruta? */
export function puedeEntrar(path: string, opciones: string[]): boolean {
  const r = rutaDeOpcion(path);
  if (!r) return true;
  return opciones.some((h) => ruta(h) === r);
}

/** ¿El nivel alcanza para todas las opciones marcadas? */
export function nivelAlcanza(nivel: string, opciones: string[]): boolean {
  const m = new Map(todas().map((o) => [o.href, o.req]));
  return opciones.every((h) => m.get(h)?.(nivel) ?? true);
}

/**
 * El nivel más bajo que alcanza para todas las opciones marcadas. Se prueba de menor a mayor;
 * administrador siempre alcanza.
 */
export function nivelMinimo(opciones: string[]): string {
  return JERARQUIA.find((n) => nivelAlcanza(n, opciones)) ?? "administrador";
}

/** Normaliza lo marcado: solo opciones que existen, sin repetir, en el orden del menú. */
export function limpiarOpciones(opciones: string[]): string[] {
  const s = new Set(opciones);
  return hrefsCatalogo().filter((h) => s.has(h));
}

/** El nivel que se guarda: el elegido si alcanza; si no, el mínimo que piden las opciones. */
export function nivelEfectivo(elegido: string, opciones: string[]): string {
  return JERARQUIA.includes(elegido) && nivelAlcanza(elegido, opciones) ? elegido : nivelMinimo(opciones);
}
