"use client";

import { useEffect, useMemo, useState } from "react";
import { bonosRedimibles } from "./actions";
import type { SaldoRedimible } from "@/lib/bonos/bonos-bd";
import { claveBono, previsualizarRedencion } from "@/lib/bonos/taquilla";
import { formatearCOP, formatearMiles } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";

/** Un bono ya puesto en el tiquete. `partes` = cuántos a cada valor de parque (reparto FIFO). */
export interface BonoTiquete {
  key: number;
  clienteId: string; cliente: string; anio: number; lote: number; paqueteId: string; paquete: string;
  cantidad: number;
  partes: { valorParque: number; cantidad: number }[];
}

/**
 * Selector de "Redimir bono": empresa → lote + paquete (con fecha de entrega, vencimiento y saldo,
 * para cotejar con el lote y la fecha impresos en el bono) → cantidad. Pide los saldos frescos al
 * abrir; sin internet no hay redención (el servidor valida el saldo bajo bloqueo).
 */
export default function RedimirBono({
  enTiquete, corrigeVentaId, onAgregar, onCerrar,
}: {
  /** Lo que ya está en el tiquete, para no ofrecer más del saldo. */
  enTiquete: BonoTiquete[];
  corrigeVentaId?: string | null;
  onAgregar: (b: Omit<BonoTiquete, "key">) => void;
  onCerrar: () => void;
}) {
  const [estado, setEstado] = useState<"inicial" | "cargando" | "listo" | "error">("inicial");
  const [error, setError] = useState("");
  const [hoy, setHoy] = useState("");
  const [filas, setFilas] = useState<SaldoRedimible[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [fila, setFila] = useState<SaldoRedimible | null>(null);
  const [cantidad, setCantidad] = useState(1);

  async function cargar() {
    setEstado("cargando");
    setError("");
    try {
      const r = await bonosRedimibles(corrigeVentaId ?? null);
      if (!r.ok) { setError(r.error); setEstado("error"); return; }
      setHoy(r.hoy); setFilas(r.filas); setEstado("listo");
    } catch {
      setError("No hay conexión con el servidor. Para redimir bonos se necesita internet: el saldo del lote se revisa en línea.");
      setEstado("error");
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void cargar(); }, []);

  const usadoEnTiquete = (f: SaldoRedimible) => enTiquete.filter((b) => claveBono(b) === claveBono(f)).reduce((t, b) => t + b.cantidad, 0);
  const disponible = (f: SaldoRedimible) => Math.max(0, f.saldo - usadoEnTiquete(f));

  const empresas = useMemo(() => {
    const m = new Map<string, { clienteId: string; cliente: string; nit: string | null; saldo: number }>();
    for (const f of filas) {
      const x = m.get(f.clienteId) ?? { clienteId: f.clienteId, cliente: f.cliente, nit: f.nit, saldo: 0 };
      x.saldo += f.saldo;
      m.set(f.clienteId, x);
    }
    const q = busqueda.trim().toUpperCase();
    return [...m.values()]
      .filter((e) => !q || e.cliente.toUpperCase().includes(q) || (e.nit ?? "").includes(q) || filas.some((f) => f.clienteId === e.clienteId && String(f.lote) === q))
      .sort((a, b) => a.cliente.localeCompare(b.cliente));
  }, [filas, busqueda]);

  const filasEmpresa = filas.filter((f) => f.clienteId === clienteId);
  const maximo = fila ? disponible(fila) : 0;
  // Reparto como lo hará el servidor (FIFO), descontando lo que ya está en el tiquete de ese lote.
  const preview = useMemo(() => {
    if (!fila) return null;
    // Lo que ya está en el tiquete se descuenta en el mismo orden del servidor: primero lo que se
    // retoma de la venta corregida, luego el saldo normal (de la entrega más vieja a la más nueva).
    let yaUsado = usadoEnTiquete(fila);
    const lineas = fila.lineas.map((l) => ({ id: l.detalleId, fechaEntrega: l.fechaEntrega, vence: l.vence, saldo: l.saldo, valorParque: l.valorParque, retoma: l.retoma }));
    for (const l of lineas) { const q = Math.min(l.retoma, yaUsado); l.retoma -= q; l.saldo -= q; yaUsado -= q; }
    for (const l of lineas) { const q = Math.min(l.saldo, yaUsado); l.saldo -= q; yaUsado -= q; }
    return previsualizarRedencion(cantidad, lineas, hoy);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fila, cantidad, hoy, enTiquete]);

  const empresaSel = clienteId ? filas.find((f) => f.clienteId === clienteId) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-3xl rounded-2xl bg-white p-4 shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-black text-ranch-marron">🎟️ Redimir bono sin QR</h2>
          <button onClick={onCerrar} className="h-11 rounded-xl px-4 text-lg font-bold text-ranch-marron/60 hover:bg-ranch-marron/10" aria-label="Cerrar">✕</button>
        </div>

        {estado === "cargando" && <p className="py-8 text-center text-ranch-marron/60">Buscando bonos con saldo…</p>}
        {estado === "error" && (
          <div className="rounded-lg bg-red-50 px-3 py-3 text-sm text-red-700">
            <p className="font-semibold">{error}</p>
            <button onClick={cargar} className="mt-2 rounded-lg bg-red-600 px-4 py-2 font-semibold text-white">Volver a intentar</button>
          </div>
        )}

        {estado === "listo" && !clienteId && (
          <>
            <p className="mb-2 text-sm text-ranch-marron/70">1. Escoge la empresa del bono (o escribe el número de lote). Los lotes con QR no salen aquí: se escanean.</p>
            <input
              autoFocus value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar empresa, NIT o lote…"
              className="mb-3 w-full rounded-xl border-2 border-ranch-marron/25 px-4 py-3 text-lg focus:border-ranch-dorado focus:outline-none"
            />
            {empresas.length === 0 && <p className="py-4 text-center text-ranch-marron/60">No hay bonos vigentes con saldo{busqueda ? " para esa búsqueda" : ""}.</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              {empresas.map((e) => (
                <button
                  key={e.clienteId} onClick={() => { setClienteId(e.clienteId); setFila(null); }}
                  className="flex min-h-[3.5rem] items-center justify-between rounded-xl border-2 border-ranch-marron/15 px-4 py-2 text-left hover:border-ranch-dorado active:scale-[0.99]"
                >
                  <span className="font-bold text-ranch-marron">{e.cliente}</span>
                  <span className="text-sm text-ranch-marron/60">{formatearMiles(e.saldo)} por redimir</span>
                </button>
              ))}
            </div>
          </>
        )}

        {estado === "listo" && clienteId && !fila && (
          <>
            <div className="mb-2 flex items-center gap-2">
              <button onClick={() => setClienteId(null)} className="rounded-lg px-3 py-2 text-sm font-semibold text-ranch-marron/70 hover:bg-ranch-marron/10">← Empresas</button>
              <p className="text-sm text-ranch-marron/70">2. <strong>{empresaSel?.cliente}</strong>: escoge el lote y paquete. Coteja el <strong>lote</strong> y la <strong>fecha</strong> impresos en el bono.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-ranch-marron/60">
                  <tr><th className="py-2">Lote / año</th><th>Paquete</th><th>Entrega</th><th>Vence</th><th className="text-right">Saldo</th><th /></tr>
                </thead>
                <tbody>
                  {filasEmpresa.map((f) => {
                    const disp = disponible(f);
                    return (
                      <tr key={claveBono(f)} className="border-t border-ranch-marron/10">
                        <td className="py-2 text-lg font-black text-ranch-marron">{f.lote}<span className="text-sm font-semibold text-ranch-marron/50">/{f.anio}</span></td>
                        <td className="font-semibold">{f.paquete}</td>
                        <td>{[...new Set(f.lineas.map((l) => fechaAMD(l.fechaEntrega)))].join(" · ")}</td>
                        <td>{fechaAMD(f.vence)}</td>
                        <td className="text-right font-bold">{formatearMiles(disp)}{disp !== f.saldo && <span className="block text-[11px] font-normal text-ranch-marron/50">{formatearMiles(f.saldo - disp)} ya en el tiquete</span>}</td>
                        <td className="pl-2 text-right">
                          <button
                            disabled={disp <= 0} onClick={() => { setFila(f); setCantidad(1); }}
                            className="h-11 rounded-xl bg-ranch-marron px-4 font-bold text-ranch-crema hover:bg-ranch-marron-oscuro disabled:opacity-30"
                          >Escoger</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {estado === "listo" && fila && (
          <>
            <div className="mb-3 flex items-center gap-2">
              <button onClick={() => setFila(null)} className="rounded-lg px-3 py-2 text-sm font-semibold text-ranch-marron/70 hover:bg-ranch-marron/10">← Lotes</button>
              <p className="text-sm text-ranch-marron/70">3. ¿Cuántos bonos? Cada bono es una persona y una manilla.</p>
            </div>
            <div className="rounded-xl bg-ranch-crema/50 p-3 text-ranch-marron">
              <p className="font-bold">{fila.cliente} · Lote {fila.lote}/{fila.anio} · {fila.paquete}</p>
              <p className="text-sm text-ranch-marron/70">Vence {fechaAMD(fila.vence)} · quedan {formatearMiles(maximo)} por redimir</p>
            </div>
            <div className="my-4 flex items-center justify-center gap-3">
              <button onClick={() => setCantidad((c) => Math.max(1, c - 1))} className="h-14 w-14 rounded-xl bg-ranch-marron/10 text-3xl font-bold text-ranch-marron active:scale-95" aria-label="Uno menos">−</button>
              <input
                value={cantidad || ""} inputMode="numeric" aria-label="Cantidad de bonos"
                onChange={(e) => setCantidad(Math.min(maximo, parseInt(e.target.value.replace(/\D/g, ""), 10) || 0))}
                className="h-14 w-28 rounded-xl border-2 border-ranch-marron/25 text-center text-3xl font-black focus:border-ranch-dorado focus:outline-none"
              />
              <button onClick={() => setCantidad((c) => Math.min(maximo, c + 1))} className="h-14 w-14 rounded-xl bg-ranch-marron text-3xl font-bold text-ranch-crema active:scale-95" aria-label="Uno más">+</button>
            </div>
            {preview && (
              <p className="mb-3 text-center text-sm text-ranch-marron/70">
                Suma a la venta {formatearCOP(preview.valor)} (parte de parque, ya pagada por la empresa: se cobra con PREPAGADO).
              </p>
            )}
            <button
              disabled={!preview || cantidad < 1 || cantidad > maximo || preview.faltante > 0}
              onClick={() => {
                if (!preview) return;
                onAgregar({ clienteId: fila.clienteId, cliente: fila.cliente, anio: fila.anio, lote: fila.lote, paqueteId: fila.paqueteId, paquete: fila.paquete, cantidad, partes: preview.porValor });
              }}
              className="w-full rounded-xl bg-ranch-verde px-4 py-4 text-lg font-bold text-white disabled:opacity-40"
            >
              Agregar {formatearMiles(cantidad)} bono{cantidad === 1 ? "" : "s"} al tiquete
            </button>
          </>
        )}
      </div>
    </div>
  );
}
