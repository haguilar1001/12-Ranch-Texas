"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { registrarEntrega, type EmpresaBono } from "../actions";
import NuevaEmpresa from "./NuevaEmpresa";
import { valorVigente, vigenciaPorDefecto, totalesEntrega, type ValorPaquete } from "@/lib/bonos/bonos";
import { formatearCOP, formatearMiles } from "@/lib/dinero/cop";

interface Paquete { id: string; nombre: string; historial: ValorPaquete[] }
interface Linea { paqueteId: string; cantidad: string; descripcion: string }

export default function NuevaEntregaClient({ hoy, empresas: registradas, paquetes }: { hoy: string; empresas: EmpresaBono[]; paquetes: Paquete[] }) {
  const router = useRouter();
  // Empresas creadas aquí mismo: se suman a la lista sin recargar (y sin repetirlas si ya llegaron del servidor).
  const [creadas, setCreadas] = useState<EmpresaBono[]>([]);
  const [creandoEmpresa, setCreandoEmpresa] = useState(false);
  const empresas = [...registradas, ...creadas.filter((c) => !registradas.some((r) => r.id === c.id))].sort((a, b) => a.nombre.localeCompare(b.nombre));
  const [f, setF] = useState({ clienteId: "", lote: "", fecha: hoy, vence: "", motivoVence: "", observaciones: "" });
  const [lineas, setLineas] = useState<Linea[]>([{ paqueteId: "", cantidad: "", descripcion: "" }]);
  const [cxc, setCxc] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const porDefecto = vigenciaPorDefecto(f.fecha || hoy);
  const vence = f.vence || porDefecto;
  const cambiaVence = vence !== porDefecto;

  // Valores del catálogo a la fecha de entrega (solo lectura: el servidor los vuelve a tomar).
  const calc = lineas.map((l) => {
    const p = paquetes.find((x) => x.id === l.paqueteId);
    const v = p ? valorVigente(p.historial, f.fecha) : null;
    const cantidad = Number(l.cantidad) || 0;
    return { p, v, cantidad };
  });
  const tot = totalesEntrega(calc.map((c) => ({ cantidad: c.cantidad, valorParque: c.v?.valorParque ?? 0, valorRestaurante: c.v?.valorRestaurante ?? 0 })));
  // Con total de PARQUE $0 no hay nada que cobrar: se desmarca solo, salvo que el usuario ya lo haya decidido.
  const generarCxc = tot.parque > 0 && cxc;
  const campo = "w-full rounded border px-2 py-1 text-sm";

  const setLinea = (i: number, c: Partial<Linea>) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...c } : l)));

  async function guardar() {
    setMsg(null);
    setOcupado(true);
    const r = await registrarEntrega({
      clienteId: f.clienteId, lote: f.lote.trim() === "" ? NaN : Number(f.lote), fechaEntrega: f.fecha, vence: cambiaVence ? vence : null, motivoVence: cambiaVence ? f.motivoVence : null,
      lineas: lineas.map((l) => ({ paqueteId: l.paqueteId, cantidad: Number(l.cantidad), descripcion: l.descripcion || null })),
      observaciones: f.observaciones || null, generarCuentaCobrar: generarCxc,
    });
    setOcupado(false);
    if (r.ok && r.destino) router.push(r.destino);
    else setMsg(r.error ?? "No se pudo guardar.");
  }

  return (
    <main className="mx-auto max-w-4xl p-4 sm:p-6">
      <Link href="/admin/bonos" className="text-sm underline">← Bonos empresariales</Link>
      <h1 className="mb-1 text-3xl font-black text-ranch-marron">Nueva entrega de bonos</h1>
      <p className="mb-4 text-sm text-ranch-marron/60">Los valores salen del catálogo vigente en la fecha de entrega y quedan fijos en esta entrega aunque después cambie el catálogo.</p>

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-ranch-marron/15 bg-white p-4 sm:grid-cols-2">
        <div className="text-sm sm:col-span-2">
          <label htmlFor="empresa-bono">Empresa</label>
          <div className="flex gap-2">
            <select id="empresa-bono" className={campo} value={f.clienteId} onChange={(e) => setF({ ...f, clienteId: e.target.value })}>
              <option value="">Escoge la empresa…</option>
              {empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}{e.nit ? ` · ${e.nit}` : ""}</option>)}
            </select>
            {!creandoEmpresa && <button type="button" onClick={() => setCreandoEmpresa(true)} className="shrink-0 rounded border border-ranch-marron/30 px-3 py-1 font-bold text-ranch-marron">+ Nueva empresa</button>}
          </div>
        </div>
        {creandoEmpresa && (
          <NuevaEmpresa
            onCancelar={() => setCreandoEmpresa(false)}
            onCreada={(e) => { setCreadas((xs) => [...xs, e]); setF((x) => ({ ...x, clienteId: e.id })); setCreandoEmpresa(false); }}
          />
        )}
        <label className="text-sm">N.° de lote (el impreso en el bono)
          <input className={campo} inputMode="numeric" value={f.lote} onChange={(e) => setF({ ...f, lote: e.target.value.replace(/\D/g, "") })} />
        </label>
        <label className="text-sm">Fecha de entrega
          <input type="date" className={campo} max={hoy} value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value, vence: "" })} />
        </label>
        <label className="text-sm">Vigencia (vence)
          <input type="date" className={campo} value={vence} min={f.fecha} onChange={(e) => setF({ ...f, vence: e.target.value })} />
          <span className="text-xs text-ranch-marron/60">Por defecto {porDefecto}; ese día todavía se redime.</span>
        </label>
        {cambiaVence && (
          <label className="text-sm">Motivo del cambio de vigencia
            <input className={campo} value={f.motivoVence} onChange={(e) => setF({ ...f, motivoVence: e.target.value })} />
          </label>
        )}
        <label className="text-sm sm:col-span-2">Observaciones (opcional)
          <input className={campo} value={f.observaciones} onChange={(e) => setF({ ...f, observaciones: e.target.value })} />
        </label>
      </div>

      <h2 className="mb-2 mt-5 text-lg font-black text-ranch-marron">Paquetes</h2>
      <div className="overflow-x-auto rounded-xl border border-ranch-marron/15 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-ranch-marron/5 text-left text-xs uppercase text-ranch-marron/70">
            <tr><th className="p-2">Paquete</th><th className="p-2">Descripción</th><th className="p-2 w-24">Cantidad</th><th className="p-2 text-right">Parque</th><th className="p-2 text-right">Restaurante</th><th className="p-2 text-right">Total línea</th><th /></tr>
          </thead>
          <tbody>
            {lineas.map((l, i) => {
              const c = calc[i];
              return (
                <tr key={i} className="border-t border-ranch-marron/10">
                  <td className="p-2">
                    <select className={campo} value={l.paqueteId} onChange={(e) => setLinea(i, { paqueteId: e.target.value })}>
                      <option value="">Escoge…</option>
                      {paquetes.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                    </select>
                    {c.p && !c.v && <span className="text-xs text-red-700">Sin valor vigente a esa fecha</span>}
                  </td>
                  <td className="p-2"><input className={campo} placeholder="opcional (ej. cortesía niños)" value={l.descripcion} onChange={(e) => setLinea(i, { descripcion: e.target.value })} /></td>
                  <td className="p-2"><input className={campo} inputMode="numeric" value={l.cantidad} onChange={(e) => setLinea(i, { cantidad: e.target.value.replace(/\D/g, "") })} /></td>
                  <td className="p-2 text-right whitespace-nowrap">{c.v ? formatearCOP(c.v.valorParque * c.cantidad) : "—"}<div className="text-xs text-ranch-marron/50">{c.v ? `${formatearCOP(c.v.valorParque)} c/u` : ""}</div></td>
                  <td className="p-2 text-right whitespace-nowrap">{c.v ? formatearCOP(c.v.valorRestaurante * c.cantidad) : "—"}<div className="text-xs text-ranch-marron/50">{c.v ? `${formatearCOP(c.v.valorRestaurante)} c/u` : ""}</div></td>
                  <td className="p-2 text-right font-bold whitespace-nowrap">{c.v ? formatearCOP((c.v.valorParque + c.v.valorRestaurante) * c.cantidad) : "—"}</td>
                  <td className="p-2">{lineas.length > 1 && <button type="button" className="text-red-700" onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}>Quitar</button>}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ranch-marron/20 font-bold">
              <td className="p-2" colSpan={2}>Total · {formatearMiles(tot.cantidad)} bono(s)</td><td />
              <td className="p-2 text-right whitespace-nowrap">{formatearCOP(tot.parque)}</td>
              <td className="p-2 text-right whitespace-nowrap">{formatearCOP(tot.restaurante)}</td>
              <td className="p-2 text-right whitespace-nowrap">{formatearCOP(tot.total)}</td><td />
            </tr>
          </tfoot>
        </table>
      </div>
      <button type="button" className="mt-2 text-sm underline" onClick={() => setLineas((ls) => [...ls, { paqueteId: "", cantidad: "", descripcion: "" }])}>+ Agregar paquete</button>

      <label className="mt-4 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={generarCxc} disabled={tot.parque === 0} onChange={(e) => { setCxc(e.target.checked); }} />
        <span>
          <b>Generar cuenta por cobrar</b>. Cuenta por cobrar: <b>{formatearCOP(tot.parque)}</b> (solo parque; el restaurante se cobra aparte), con vencimiento el día de la entrega.
          {tot.parque === 0 && <span className="block text-xs text-ranch-marron/60">Sin valor de parque que cobrar: no se genera.</span>}
          <span className="block text-xs text-ranch-marron/60">Desmárcalo si ya se cobró por fuera. Si la empresa tiene un anticipo, se cruza solo.</span>
        </span>
      </label>

      {msg && <p className="mt-3 rounded bg-red-50 p-2 text-sm text-red-800">{msg}</p>}
      <div className="mt-4 flex gap-3">
        <button disabled={ocupado} onClick={guardar} className="rounded bg-ranch-marron px-4 py-2 font-bold text-ranch-crema disabled:opacity-50">{ocupado ? "Guardando…" : "Registrar entrega"}</button>
        <Link href="/admin/bonos" className="px-3 py-2 underline">Cancelar</Link>
      </div>
    </main>
  );
}
