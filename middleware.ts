import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { leerToken } from "@/lib/auth/session";

// Defensa en profundidad: además de la verificación por página, el middleware bloquea las
// rutas protegidas sin sesión válida.
//
// También pasa la ruta pedida en la cabecera `x-ruta` (siempre la pone él, así no se puede
// falsificar desde el navegador): con ella obtenerSesion revisa si el PERFIL del usuario tiene
// marcada la opción del menú de esa ruta. Por eso corre en todas las rutas, no solo las protegidas.
const PROTEGIDAS = ["/taquilla", "/caja", "/escaneo", "/admin", "/perfil"];

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (PROTEGIDAS.some((p) => path === p || path.startsWith(p + "/"))) {
    const token = req.cookies.get("rt_sesion")?.value;
    const sesion = token ? await leerToken(token) : null;
    if (!sesion) {
      const url = req.nextUrl.clone();
      url.pathname = "/login";
      return NextResponse.redirect(url);
    }
  }
  const h = new Headers(req.headers);
  h.set("x-ruta", path);
  return NextResponse.next({ request: { headers: h } });
}

export const config = {
  // Todo menos los archivos estáticos de Next y los que tienen extensión (iconos, manifest…).
  matcher: ["/((?!_next/static|_next/image|.*\\.[a-zA-Z0-9]+$).*)"],
};
