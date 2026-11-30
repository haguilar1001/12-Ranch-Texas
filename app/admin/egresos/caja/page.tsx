import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { rubrosParaEscoger } from "@/lib/catalogos/rubros-bd";
import { claseSugerida } from "@/lib/caja/clase-egreso";
import EgresosCajaClient from "./EgresosCajaClient";

export const dynamic = "force-dynamic";

// Egresos de caja: qué es cada uno (recaudo, gasto, devolución u otro). Aquí se clasifican los que
// quedaron sin clasificar y se corrige cualquiera. Solo los gastos entran al estado de resultados.
export default async function EgresosCajaPage({ searchParams }: { searchParams: Promise<{ mes?: string; ver?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Necesitas rol de supervisor.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const soloSin = sp.ver === "sin";
  const mes = /^\d{4}-\d{2}$/.test(sp.mes ?? "") ? sp.mes! : hoy.slice(0, 7);
  const [a, m] = mes.split("-").map(Number);
  const desde = new Date(`${mes}-01T00:00:00-05:00`);
  const hasta = new Date(`${m === 12 ? a + 1 : a}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01T00:00:00-05:00`);

  const [movs, rubros, sinTotal] = await Promise.all([
    prisma.movimientoCaja.findMany({
      where: { tipo: "egreso", ...(soloSin ? { OR: [{ clase_egreso: null }, { clase_egreso: "gasto", rubro_gasto_id: null }] } : { creado_en: { gte: desde, lt: hasta } }) },
      orderBy: { creado_en: "desc" }, take: 500,
      include: { turno: { select: { caja: { select: { nombre: true } }, usuario: { select: { nombre: true } } } } },
    }),
    rubrosParaEscoger(),
    prisma.movimientoCaja.count({ where: { tipo: "egreso", OR: [{ clase_egreso: null }, { clase_egreso: "gasto", rubro_gasto_id: null }] } }),
  ]);

  return (
    <EgresosCajaClient
      mes={mes} hoy={hoy} soloSin={soloSin} sinClasificar={sinTotal} rubros={rubros}
      egresos={movs.map((x) => ({
        id: x.id, numero: x.numero, fecha: x.creado_en.toISOString(), concepto: x.concepto, tercero: x.tercero, monto: x.monto,
        caja: x.turno.caja.nombre, cajero: x.turno.usuario.nombre, clase: x.clase_egreso, rubroId: x.rubro_gasto_id,
        sugerida: x.clase_egreso ? null : claseSugerida(x.concepto), automatico: x.clasificado_por === "clasificacion-automatica",
      }))}
    />
  );
}
