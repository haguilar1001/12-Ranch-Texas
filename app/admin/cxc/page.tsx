import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { resumenCartera, cuentasCobrar, dia } from "@/lib/cxc/cxc-bd";
import CarteraClient from "./CarteraClient";

export const dynamic = "force-dynamic";

// Cuentas por cobrar: quién nos debe, cuánto está vencido, abonos y anticipos.
export default async function CarteraPage({ searchParams }: { searchParams: Promise<{ cliente?: string; edad?: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const sp = await searchParams;
  const [r, cuentas, lineas] = await Promise.all([
    resumenCartera(hoy),
    prisma.cuentaTesoreria.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: [{ orden: "asc" }, { nombre: "asc" }] }),
    prisma.ventaHistorica.findMany({ distinct: ["producto"], select: { producto: true } }),
  ]);
  const sel = sp.cliente ? await prisma.clienteCredito.findUnique({ where: { id: sp.cliente } }) : null;
  const detalle = sel ? {
    cliente: { id: sel.id, nombre: sel.nombre, nit: sel.nit, tipo: sel.tipo, plazo: sel.plazo_dias, contacto: sel.contacto, telefono: sel.telefono, email: sel.email, observaciones: sel.observaciones, activo: sel.activo },
    cuentas: (await cuentasCobrar(hoy, { clienteId: sel.id })).slice(-60).reverse(),
    abonos: (await prisma.abonoCliente.findMany({ where: { cliente_id: sel.id }, include: { cuenta: { select: { nombre: true } }, aplicaciones: { where: { anulada: false }, select: { valor: true } } }, orderBy: { fecha: "desc" }, take: 40 }))
      .map((a) => ({ id: a.id, fecha: dia(a.fecha), valor: a.valor, aplicado: a.aplicaciones.reduce((t, x) => t + x.valor, 0), cuenta: a.cuenta?.nombre ?? null, referencia: a.referencia, anulado: a.anulado, motivo: a.motivo_anulacion })),
  } : null;
  return (
    <CarteraClient
      key={sp.cliente ?? "todos"}
      hoy={hoy}
      edadInicial={sp.edad ?? null}
      resumen={{ total: r.total, vencido: r.vencido, aFavor: r.aFavor, edades: r.edades }}
      clientes={r.porCliente}
      cuentasPendientes={r.cuentas}
      cuentasTesoreria={cuentas}
      lineas={lineas.map((l) => l.producto).filter((l) => l !== "GRANJA").sort()}
      detalle={detalle}
    />
  );
}
