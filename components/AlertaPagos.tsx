import Link from "next/link";
import { fechaBogota } from "@/lib/tiempo";
import { formatearCOP } from "@/lib/dinero/cop";
import { alertasVencimiento } from "@/lib/cxp/cxp-bd";

// Alerta de vencimientos de cuentas por pagar: vencidas, que vencen hoy y en los próximos 7 días.
// No muestra nada si no hay de qué avisar.
export default async function AlertaPagos({ className = "" }: { className?: string }) {
  const a = await alertasVencimiento(fechaBogota());
  const partes = [
    a.vencida.n ? { t: `${a.vencida.n} vencida(s) por ${formatearCOP(a.vencida.total)}`, tramo: "vencida", fuerte: true } : null,
    a.hoy.n ? { t: `${a.hoy.n} vence(n) hoy por ${formatearCOP(a.hoy.total)}`, tramo: "hoy", fuerte: true } : null,
    a.semana.n ? { t: `${a.semana.n} en los próximos 7 días por ${formatearCOP(a.semana.total)}`, tramo: "semana", fuerte: false } : null,
  ].filter((x): x is { t: string; tramo: string; fuerte: boolean } => !!x);
  if (!partes.length) return null;
  const grave = a.vencida.n > 0 || a.hoy.n > 0;
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-2 px-3 py-2 text-sm ${grave ? "border-red-300 bg-red-50 text-red-800" : "border-amber-300 bg-amber-50 text-amber-900"} ${className}`}>
      <span className="font-bold">⏰ Pagos a proveedores:</span>
      {partes.map((p) => (
        <Link key={p.tramo} href={`/admin/cxp?tramo=${p.tramo}`} className={`underline ${p.fuerte ? "font-semibold" : ""}`}>{p.t}</Link>
      ))}
      <Link href="/admin/cxp/programacion" className="ml-auto text-xs underline">Programación de pagos →</Link>
    </div>
  );
}
