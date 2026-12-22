import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { obtenerSesion, tieneRol } from "@/lib/auth/sesion";
import { fechaBogota, fechaAMD } from "@/lib/tiempo";
import { formatearCOP, formatearMiles } from "@/lib/dinero/cop";
import { consultaLote } from "@/lib/bonos/bonos-bd";
import { ETIQUETA_ESTADO } from "@/lib/bonos/reportes";
import AccionesEntrega from "./AccionesEntrega";
import QrEntrega from "./QrEntrega";

export const dynamic = "force-dynamic";

export default async function LotePage({ params }: { params: Promise<{ anio: string; numero: string }> }) {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (!tieneRol(s.rol, "supervisor")) return <main className="p-6">Solo supervisores y administradores.</main>;
  const p = await params;
  if (!/^\d{4}$/.test(p.anio) || !/^\d+$/.test(p.numero)) notFound();
  const hoy = fechaBogota();
  const l = await consultaLote(Number(p.anio), Number(p.numero), hoy);
  if (!l) notFound();
  const t = l.totales;

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <Link href="/admin/bonos" className="text-sm underline">← Bonos empresariales</Link>
      <h1 className="mb-1 text-3xl font-black text-ranch-marron">Lote {l.numero} <span className="text-ranch-marron/50">/ {l.anio}</span></h1>
      <p className="mb-4 text-sm text-ranch-marron/70">
        <Link href={`/admin/cxc?cliente=${l.cliente.id}`} className="font-bold underline">{l.cliente.nombre}</Link>{l.cliente.nit ? ` · NIT ${l.cliente.nit}` : ""} · Estado: <b>{ETIQUETA_ESTADO[l.estado]}</b>
      </p>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Caja t="Entregados" v={formatearMiles(t.entregado)} />
        <Caja t="Redimidos" v={formatearMiles(t.redimido)} />
        <Caja t="Vencidos" v={formatearMiles(t.vencido)} />
        <Caja t="Saldo" v={formatearMiles(t.saldo)} fuerte />
        <Caja t="Saldo en $" v={formatearCOP(t.valorSaldo.parque + t.valorSaldo.restaurante)} sub={`parque ${formatearCOP(t.valorSaldo.parque)} · restaurante ${formatearCOP(t.valorSaldo.restaurante)}`} />
      </div>

      <h2 className="mb-2 text-lg font-black text-ranch-marron">Saldo por paquete</h2>
      <div className="mb-5 overflow-x-auto rounded-xl border border-ranch-marron/15 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-ranch-marron/5 text-left text-xs uppercase text-ranch-marron/70">
            <tr><th className="p-2">Entrega</th><th className="p-2">Paquete</th><th className="p-2 text-right">Entregados</th><th className="p-2 text-right">Redimidos</th><th className="p-2 text-right">Vencidos</th><th className="p-2 text-right">Saldo</th><th className="p-2">Vence</th><th className="p-2">Estado</th></tr>
          </thead>
          <tbody>
            {l.lineas.map((x) => (
              <tr key={x.detalleId} className="border-t border-ranch-marron/10">
                <td className="p-2">N.° {x.entregaNumero} · {fechaAMD(x.fechaEntrega)}</td>
                <td className="p-2">{x.paquete}{x.descripcion ? <span className="text-ranch-marron/60"> · {x.descripcion}</span> : null}
                  {x.descuentoParque > 0 && <span className="block text-xs text-ranch-marron/60">Parque {formatearCOP(x.valorParque)} c/u · descuento {x.descuentoPorcentaje !== null ? `${String(x.descuentoPorcentaje).replace(".", ",")} % (${formatearCOP(x.descuentoParque)})` : formatearCOP(x.descuentoParque)}</span>}
                </td>
                <td className="p-2 text-right">{formatearMiles(x.cantidad)}</td><td className="p-2 text-right">{formatearMiles(x.redimido)}</td><td className="p-2 text-right">{formatearMiles(x.vencido)}</td><td className="p-2 text-right font-bold">{formatearMiles(x.saldo)}</td>
                <td className="p-2 whitespace-nowrap">{fechaAMD(x.vence)}</td><td className="p-2">{ETIQUETA_ESTADO[x.estado]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mb-2 text-lg font-black text-ranch-marron">Entregas</h2>
      <div className="space-y-3">
        {l.entregas.map((e) => {
          const anulada = e.estado === "anulada";
          const hayRedimidos = e.redenciones.some((r) => !r.anulada);
          return (
            <section key={e.id} className={`rounded-xl border p-3 ${anulada ? "border-gray-300 bg-gray-50 text-gray-500" : "border-ranch-marron/15 bg-white"}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-black text-ranch-marron">Entrega N.° {e.numero} · {fechaAMD(e.fechaEntrega)}{anulada ? " · ANULADA" : ""}{e.cerrada ? " · cerrada por vencimiento" : ""}</h3>
                <span className="text-sm">{formatearMiles(e.cantidad)} bono(s) · parque {formatearCOP(e.totalParque)} · restaurante {formatearCOP(e.totalRestaurante)}</span>
              </div>
              <p className="text-sm">
                Vence {fechaAMD(e.vence)}{e.motivoVence ? ` (${e.motivoVence})` : ""}
                {e.cuentaCobrar ? <> · Cuenta por cobrar <Link href={`/admin/cxc?cliente=${l.cliente.id}`} className="underline">N.° {e.cuentaCobrar.numero}</Link> ({e.cuentaCobrar.estado}, {formatearCOP(e.cuentaCobrar.valor)})</> : " · Sin cuenta por cobrar"}
              </p>
              {e.observaciones && <p className="text-sm text-ranch-marron/70">{e.observaciones}</p>}
              {anulada && e.motivoAnulacion && <p className="text-sm">Motivo de anulación: {e.motivoAnulacion}</p>}
              {!anulada && !e.cerrada && (() => {
                const ls = l.lineas.filter((x) => x.entregaId === e.id);
                return <QrEntrega entregaId={e.id} qrs={ls.reduce((t, x) => t + x.qrs, 0)} saldo={ls.reduce((t, x) => t + x.saldo, 0)} correo={l.cliente.email} enviado={e.qrEnviadoA && e.qrEnviadoEn ? `Enviado a ${e.qrEnviadoA} el ${fechaAMD(e.qrEnviadoEn)}` : null} />;
              })()}
              {!anulada && !e.cerrada && <AccionesEntrega entregaId={e.id} vence={e.vence} fechaEntrega={e.fechaEntrega} puedeAnular={!hayRedimidos} />}
              {e.redenciones.length > 0 && (
                <table className="mt-2 w-full text-xs">
                  <thead className="text-left uppercase text-ranch-marron/60"><tr><th className="py-1">Redención</th><th>Paquete</th><th className="text-right">Cant.</th><th className="text-right">Parque</th><th className="text-right">Restaurante</th><th>Venta</th></tr></thead>
                  <tbody>
                    {e.redenciones.map((r) => (
                      <tr key={r.id} className={`border-t border-ranch-marron/10 ${r.anulada ? "text-gray-400 line-through" : ""}`}>
                        <td className="py-1">{fechaAMD(r.fecha)}</td><td>{r.paquete}</td><td className="text-right">{formatearMiles(r.cantidad)}</td>
                        <td className="text-right">{formatearCOP(r.valorParque)}</td><td className="text-right">{formatearCOP(r.valorRestaurante)}</td><td>{r.ventaId ? <Link href={`/imprimir/venta/${r.ventaId}`} className="underline">#{r.ventaNumero} · {r.ventaFecha ? fechaAMD(r.ventaFecha) : ""}</Link> : "—"}{r.anulada && r.motivoAnulacion ? <span className="block no-underline">{r.motivoAnulacion}</span> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          );
        })}
      </div>
    </main>
  );
}

function Caja({ t, v, sub, fuerte }: { t: string; v: string; sub?: string; fuerte?: boolean }) {
  return (
    <div className={`rounded-2xl p-3 ${fuerte ? "bg-ranch-marron text-ranch-crema" : "border-2 border-ranch-marron/15 bg-white"}`}>
      <p className={`text-xs uppercase ${fuerte ? "opacity-70" : "text-ranch-marron/60"}`}>{t}</p>
      <p className="text-2xl font-black">{v}</p>
      {sub ? <p className="text-xs opacity-70">{sub}</p> : null}
    </div>
  );
}
