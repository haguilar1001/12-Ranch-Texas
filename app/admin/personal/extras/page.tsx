import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { lunesDe, festivo } from "@/lib/extras/extras";
import { semanaExtras, semanasRecientes, beneficiariosLiquidacion } from "@/lib/extras/extras-bd";
import SemanaClient from "./SemanaClient";

export const dynamic = "force-dynamic";

// Extras: liquidación de la semana (lunes a domingo), pago y archivos.
export default async function ExtrasSemanaPage({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const lunes = lunesDe(/^\d{4}-\d{2}-\d{2}$/.test(sp.semana ?? "") ? sp.semana! : hoy);
  const [sem, recientes, cuentas] = await Promise.all([
    semanaExtras(lunes),
    semanasRecientes(lunesDe(hoy)),
    prisma.cuentaTesoreria.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: [{ orden: "asc" }, { nombre: "asc" }] }),
  ]);
  const beneficiarios = sem.liquidacion ? await beneficiariosLiquidacion(sem.liquidacion.id) : [];
  return (
    <SemanaClient
      hoy={hoy}
      lunes={lunes}
      dias={sem.dias.map((d) => ({ fecha: d, festivo: festivo(d) }))}
      calc={sem.calc}
      liquidacion={sem.liquidacion}
      sinLiquidar={sem.sinLiquidar}
      recientes={recientes}
      cuentas={cuentas}
      faltanDatos={beneficiarios.filter((b) => b.faltan.length).map((b) => ({ nombre: b.nombre, faltan: b.faltan }))}
    />
  );
}
