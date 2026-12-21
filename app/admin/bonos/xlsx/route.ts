import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { respuestaXlsx } from "@/lib/reportes/xlsx";
import { fechaBogota } from "@/lib/tiempo";
import { lineasBonos } from "@/lib/bonos/bonos-bd";
import { ESTADOS_BONO, type EstadoBono } from "@/lib/bonos/bonos";
import { filasSaldoExcel, filasAgrupadasExcel } from "@/lib/bonos/reportes";

// Excel de saldos de bonos con los MISMOS filtros de la pantalla (?empresa=&anio=&lote=&estado=).
// Hojas: detalle por línea, y resúmenes por empresa, por lote y por paquete.
export async function GET(req: Request) {
  const s = await obtenerSesion();
  if (!s || !tieneRol(s.rol, "supervisor")) return new Response("No autorizado", { status: 401 });
  const q = new URL(req.url).searchParams;
  const hoy = fechaBogota();
  const anio = /^\d{4}$/.test(q.get("anio") ?? "") ? Number(q.get("anio")) : undefined;
  const lote = /^\d+$/.test(q.get("lote") ?? "") ? Number(q.get("lote")) : undefined;
  const estado = ESTADOS_BONO.some((e) => e.id === q.get("estado")) ? (q.get("estado") as EstadoBono) : undefined;
  const todas = await lineasBonos(hoy, { clienteId: q.get("empresa") || undefined, anio, lote, incluirAnuladas: estado === "anulado" });
  const lineas = estado ? todas.filter((l) => l.estado === estado) : todas;
  return respuestaXlsx([
    { nombre: "Detalle", filas: filasSaldoExcel(lineas) },
    { nombre: "Por empresa", filas: filasAgrupadasExcel(lineas, ["Empresa"], (l) => [l.cliente]) },
    { nombre: "Por lote", filas: filasAgrupadasExcel(lineas, ["Empresa", "Año", "Lote"], (l) => [l.cliente, l.anio, l.lote]) },
    { nombre: "Por paquete", filas: filasAgrupadasExcel(lineas, ["Paquete"], (l) => [l.paquete]) },
  ], `Saldo de bonos ${hoy}`);
}
