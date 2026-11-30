import { describe, expect, it } from "vitest";
import { construirMenu } from "../lib/menu";
import { hrefsCatalogo, rutaDeOpcion, puedeEntrar, nivelMinimo, nivelEfectivo, limpiarOpciones, nivelAlcanza } from "../lib/perfiles";

const hrefs = (rol: string, op: string[] | null = null) => construirMenu(rol, op).flatMap((s) => (s.href ? [s.href] : (s.grupos ?? []).flatMap((g) => g.enlaces.map((e) => e.href))));

describe("perfiles", () => {
  it("el catálogo trae todas las opciones del administrador, sin Inicio, incluida Perfiles", () => {
    expect(hrefsCatalogo()).toEqual(hrefs("administrador").filter((h) => h !== "/"));
    expect(hrefsCatalogo()).toContain("/admin/usuarios/perfiles");
  });

  it("con perfil, el menú muestra solo lo marcado (Inicio siempre)", () => {
    expect(hrefs("supervisor", ["/admin/cxp", "/admin/tesoreria/flujo"])).toEqual(["/", "/admin/tesoreria/flujo", "/admin/cxp"]);
    // Lo marcado que el nivel no alcanza no sale.
    expect(hrefs("cajero", ["/taquilla", "/admin/cxp"])).toEqual(["/", "/taquilla"]);
  });

  it("asigna cada URL a la opción de ruta más larga", () => {
    expect(rutaDeOpcion("/admin/cxp/abc")).toBe("/admin/cxp");
    expect(rutaDeOpcion("/admin/cxp/programacion")).toBe("/admin/cxp/programacion");
    expect(rutaDeOpcion("/admin/usuarios/perfiles")).toBe("/admin/usuarios/perfiles");
    expect(rutaDeOpcion("/admin/equipos")).toBe("/admin/equipos");
    expect(rutaDeOpcion("/imprimir/venta/1")).toBeNull();
    expect(rutaDeOpcion("/")).toBeNull();
  });

  it("bloquea las rutas de opciones no marcadas y deja pasar las demás", () => {
    const op = ["/admin/cxp", "/admin/animales?tab=dieta"];
    expect(puedeEntrar("/admin/cxp/123", op)).toBe(true);
    expect(puedeEntrar("/admin/cxp/programacion", op)).toBe(false);
    expect(puedeEntrar("/admin/animales", op)).toBe(true); // basta una pestaña del módulo
    expect(puedeEntrar("/admin/usuarios", op)).toBe(false);
    expect(puedeEntrar("/sin-acceso", op)).toBe(true);
    expect(puedeEntrar("/", op)).toBe(true);
  });

  it("calcula el nivel mínimo que piden las opciones", () => {
    expect(nivelMinimo([])).toBe("granja");
    expect(nivelMinimo(["/vehiculos/mis-viajes"])).toBe("chofer");
    expect(nivelMinimo(["/admin/dashboard"])).toBe("consulta");
    expect(nivelMinimo(["/taquilla", "/admin/dashboard"])).toBe("cajero");
    // Granja + reportes: ni granja ni consulta alcanzan solos.
    expect(nivelMinimo(["/admin/animales?tab=dieta", "/admin/dashboard"])).toBe("supervisor");
    expect(nivelMinimo(["/admin/tarifas"])).toBe("administrador");
  });

  it("el nivel elegido se respeta si alcanza; si no, sube al mínimo", () => {
    expect(nivelEfectivo("supervisor", ["/taquilla"])).toBe("supervisor");
    expect(nivelEfectivo("cajero", ["/admin/cxp"])).toBe("supervisor");
    expect(nivelEfectivo("inventado", ["/admin/dashboard"])).toBe("consulta");
    expect(nivelAlcanza("consulta", ["/admin/animales?tab=dieta"])).toBe(false);
  });

  it("limpia opciones que no existen y repetidas", () => {
    expect(limpiarOpciones(["/admin/cxp", "/no-existe", "/taquilla", "/admin/cxp"])).toEqual(["/taquilla", "/admin/cxp"]);
  });

  it("los perfiles iniciales (uno por rol) dejan el menú igual que antes", () => {
    for (const rol of ["administrador", "supervisor", "cajero", "control_acceso", "consulta", "granja", "chofer"]) {
      const op = hrefs(rol).filter((h) => h !== "/");
      expect(hrefs(rol, op)).toEqual(hrefs(rol));
      expect(nivelAlcanza(rol, op)).toBe(true);
    }
  });
});
