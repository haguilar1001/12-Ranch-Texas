import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { lunesDe, festivo } from "@/lib/extras/extras";
import { semanaJornales, jornaleros, semanasRecientesJornales, beneficiariosJornales } from "@/lib/jornales/jornales-bd";
import JornalesClient from "./JornalesClient";

export const dynamic = "force-dynamic";

// Jornales: jornaleros por día (nombre, valor del día y qué hicieron), liquidados por semana.
export default async function JornalesPage({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const pedida = /^\d{4}-\d{2}-\d{2}$/.test(sp.semana ?? "") ? sp.semana! : hoy;
  const lunes = lunesDe(pedida > hoy ? hoy : pedida);
  const [sem, conocidos, recientes, cuentas] = await Promise.all([
    semanaJornales(lunes),
    jornaleros(true),
    semanasRecientesJornales(lunesDe(hoy)),
    prisma.cuentaTesoreria.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: [{ orden: "asc" }, { nombre: "asc" }] }),
  ]);
  const beneficiarios = sem.liquidacion ? await beneficiariosJornales(sem.liquidacion.id) : [];
  return (
    <JornalesClient
      hoy={hoy}
      lunes={lunes}
      dias={sem.dias.map((d) => ({ fecha: d, festivo: festivo(d) }))}
      jornales={sem.jornales}
      resumen={sem.resumen}
      liquidacion={sem.liquidacion}
      sinLiquidar={sem.sinLiquidar}
      conocidos={conocidos}
      recientes={recientes}
      cuentas={cuentas}
      faltanDatos={beneficiarios.filter((b) => b.faltan.length).map((b) => ({ nombre: b.nombre, faltan: b.faltan }))}
    />
  );
}
