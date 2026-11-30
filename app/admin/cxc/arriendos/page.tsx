import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota } from "@/lib/tiempo";
import { cuotasPendientes, saldoCuenta } from "@/lib/cxc/cxc";
import { dia } from "@/lib/cxc/cxc-bd";
import ArriendosClient from "./ArriendosClient";

export const dynamic = "force-dynamic";

// Arriendos: contratos con cuota mensual. Cada mes genera la cuenta de cobro y la venta (ARRIENDOS).
export default async function ArriendosPage() {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const hoy = fechaBogota();
  const [contratos, clientes, manuales] = await Promise.all([
    prisma.contratoArriendo.findMany({ include: { cliente: { select: { nombre: true } }, cuentas: { where: { estado: { not: "anulada" } }, include: { aplicaciones: { where: { anulada: false }, select: { valor: true } } } } }, orderBy: [{ activo: "desc" }, { creado_en: "asc" }] }),
    prisma.clienteCredito.findMany({ where: { activo: true }, select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
    prisma.ventaOtra.findMany({ where: { linea: "ARRIENDOS", estado: "activa", cuenta_cobrar: null }, select: { fecha: true, valor: true, descripcion: true }, orderBy: { fecha: "desc" }, take: 12 }),
  ]);
  const todas = await prisma.cuentaCobrar.findMany({ where: { contrato_id: { in: contratos.map((c) => c.id) } }, select: { contrato_id: true, periodo: true } });
  return (
    <ArriendosClient
      hoy={hoy}
      clientes={clientes}
      manuales={manuales.map((m) => ({ fecha: dia(m.fecha), valor: m.valor, descripcion: m.descripcion }))}
      contratos={contratos.map((c) => {
        const generados = new Set(todas.filter((x) => x.contrato_id === c.id).map((x) => x.periodo ?? ""));
        return {
          id: c.id, clienteId: c.cliente_id, cliente: c.cliente.nombre, descripcion: c.descripcion, cuota: c.cuota, diaCobro: c.dia_cobro,
          desde: dia(c.desde), hasta: c.hasta ? dia(c.hasta) : null, activo: c.activo,
          pendientes: cuotasPendientes({ desde: dia(c.desde), hasta: c.hasta ? dia(c.hasta) : null, diaCobro: c.dia_cobro, activo: c.activo }, hoy, generados).length,
          debe: c.cuentas.reduce((t, x) => t + saldoCuenta(x.valor, x.estado, x.aplicaciones), 0),
        };
      })}
    />
  );
}
