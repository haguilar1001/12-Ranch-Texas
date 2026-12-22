"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { registrarEntrega, type EmpresaBono } from "../actions";
import NuevaEmpresa from "./NuevaEmpresa";
import { anioDe, aplicarDescuento, siguienteLote, valorVigente, vigenciaPorDefecto, totalesEntrega, type Descuento, type ValorPaquete } from "@/lib/bonos/bonos";
import { formatearCOP, formatearMiles } from "@/lib/dinero/cop";
import { formatearEntrada, parseNumero } from "@/lib/dinero/numero";

interface Paquete { id: string; nombre: string; historial: ValorPaquete[]; deTaquilla: boolean }
interface Linea { paqueteId: string; cantidad: string; descripcion: string; descTipo: Descuento["tipo"]; descValor: string }
const LINEA_VACIA: Linea = { paqueteId: "", cantidad: "", descripcion: "", descTipo: "porcentaje", descValor: "" };

const descuentoDe = (l: Linea): Descuento | null => {
  const valor = parseNumero(l.descValor);
  return valor ? { tipo: l.descTipo, valor } : null;
};
// En % el punto del teclado numérico también vale como decimal; en pesos el punto es de miles.
const escribirDescuento = (tipo: Descuento["tipo"], t: string) => (tipo === "porcentaje" ? formatearEntrada(t.replace(".", ","), 2) : formatearEntrada(t));

export default function NuevaEntregaClient({ hoy, empresas: registradas, lotes, paquetes }: { hoy: string; empresas: EmpresaBono[]; lotes: { anio: number; numero: number; clienteId: string }[]; paquetes: Paquete[] }) {
  const router = useRouter();
  // Empresas creadas aquí mismo: se suman a la lista sin recargar (y sin repetirlas si ya llegaron del servidor).
  const [creadas, setCreadas] = useState<EmpresaBono[]>([]);
  const [creandoEmpresa, setCreandoEmpresa] = useState(false);
  const empresas = [...registradas, ...creadas.filter((c) => !registradas.some((r) => r.id === c.id))].sort((a, b) => a.nombre.localeCompare(b.nombre));
  const [f, setF] = useState({ clienteId: "", lote: "", fecha: hoy, vence: "", motivoVence: "", observaciones: "" });
  const [lineas, setLineas] = useState<Linea[]>([LINEA_VACIA]);
  const [cxc, setCxc] = useState(true);
  const [conQr, setConQr] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const porDefecto = vigenciaPorDefecto(f.fecha || hoy);
  const vence = f.vence || porDefecto;
  const cambiaVence = vence !== porDefecto;
  // `f.lote` vacío = lote nuevo: el número lo asigna el servidor al guardar; aquí solo se anticipa.
  const anio = anioDe(f.fecha || hoy);
  const lotesDelAnio = lotes.filter((l) => l.anio === anio);
  const loteNuevo = siguienteLote(anio, lotesDelAnio.map((l) => l.numero));
  const lotesEmpresa = lotesDelAnio.filter((l) => l.clienteId === f.clienteId);

  // Valores del catálogo a la fecha de entrega (solo lectura: el servidor los vuelve a tomar).
  const calc = lineas.map((l) => {
    const p = paquetes.find((x) => x.id === l.paqueteId);
    const v = p ? valorVigente(p.historial, f.fecha) : null;
    const cantidad = Number(l.cantidad) || 0;
    const d = v ? aplicarDescuento(v.valorParque, descuentoDe(l)) : null;
    const parque = d?.ok ? d.datos.valorParque : v?.valorParque ?? 0;
    return { p, v, cantidad, parque, descuento: d?.ok ? d.datos.descuento : 0, errorDescuento: d && !d.ok ? d.error : null };
  });
  const totalDescuento = calc.reduce((t, c) => t + c.cantidad * c.descuento, 0);
  const tot = totalesEntrega(calc.map((c) => ({ cantidad: c.cantidad, valorParque: c.parque, valorRestaurante: c.v?.valorRestaurante ?? 0 })));
  // Con total de PARQUE $0 no hay nada que cobrar: se desmarca solo, salvo que el usuario ya lo haya decidido.
  const generarCxc = tot.parque > 0 && cxc;
  const campo = "w-full rounded border px-2 py-1 text-sm";

  const setLinea = (i: number, c: Partial<Linea>) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...c } : l)));

  async function guardar() {
    setMsg(null);
    setOcupado(true);
    const r = await registrarEntrega({
      clienteId: f.clienteId, lote: f.lote === "" ? null : Number(f.lote), fechaEntrega: f.fecha, vence: cambiaVence ? vence : null, motivoVence: cambiaVence ? f.motivoVence : null,
      lineas: lineas.map((l) => ({ paqueteId: l.paqueteId, cantidad: Number(l.cantidad), descripcion: l.descripcion || null, descuento: descuentoDe(l) })),
      observaciones: f.observaciones || null, generarCuentaCobrar: generarCxc, conQr,
    });
    setOcupado(false);
    if (r.ok && r.destino) router.push(r.destino);
    else setMsg(r.error ?? "No se pudo guardar.");
  }

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6">
      <Link href="/admin/bonos" className="text-sm underline">← Bonos empresariales</Link>
      <h1 className="mb-1 text-3xl font-black text-ranch-marron">Nueva entrega de bonos</h1>
      <p className="mb-4 text-sm text-ranch-marron/60">Los valores salen del catálogo vigente en la fecha de entrega y quedan fijos en esta entrega aunque después cambie el catálogo. El descuento es por bono y solo sobre la parte de parque.</p>

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-ranch-marron/15 bg-white p-4 sm:grid-cols-2">
        <div className="text-sm sm:col-span-2">
          <label htmlFor="empresa-bono">Empresa</label>
          <div className="flex gap-2">
            <select id="empresa-bono" className={campo} value={f.clienteId} onChange={(e) => setF({ ...f, clienteId: e.target.value, lote: "" })}>
              <option value="">Escoge la empresa…</option>
              {empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}{e.nit ? ` · ${e.nit}` : ""}</option>)}
            </select>
            {!creandoEmpresa && <button type="button" onClick={() => setCreandoEmpresa(true)} className="shrink-0 rounded border border-ranch-marron/30 px-3 py-1 font-bold text-ranch-marron">+ Nueva empresa</button>}
          </div>
        </div>
        {creandoEmpresa && (
          <NuevaEmpresa
            onCancelar={() => setCreandoEmpresa(false)}
            onCreada={(e) => { setCreadas((xs) => [...xs, e]); setF((x) => ({ ...x, clienteId: e.id, lote: "" })); setCreandoEmpresa(false); }}
          />
        )}
        <label className="text-sm">N.° de lote (el que se imprime en el bono)
          <select className={campo} value={f.lote} onChange={(e) => setF({ ...f, lote: e.target.value })}>
            <option value="">{loteNuevo} · nuevo</option>
            {lotesEmpresa.length > 0 && (
              <optgroup label="Agregar a un lote que ya tiene esta empresa">
                {lotesEmpresa.map((l) => <option key={l.numero} value={l.numero}>{l.numero}</option>)}
              </optgroup>
            )}
          </select>
          {f.lote === "" && <span className="text-xs text-ranch-marron/60">Automático. Se confirma al guardar: imprime los bonos con el número que quede registrado.</span>}
        </label>
        <label className="text-sm">Fecha de entrega
          <input type="date" className={campo} max={hoy} value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value, vence: "", lote: e.target.value.slice(0, 4) === f.fecha.slice(0, 4) ? f.lote : "" })} />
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
            <tr><th className="p-2 min-w-48">Paquete</th><th className="p-2 min-w-20">Cantidad</th><th className="p-2">Descuento</th><th className="p-2 text-right">Parque</th><th className="p-2 text-right">Restaurante</th><th className="p-2 text-right">Total línea</th><th /></tr>
          </thead>
          <tbody>
            {lineas.map((l, i) => {
              const c = calc[i];
              return (
                <tr key={i} className="border-t border-ranch-marron/10">
                  <td className="p-2">
                    <select className={campo} value={l.paqueteId} onChange={(e) => setLinea(i, { paqueteId: e.target.value })}>
                      <option value="">Escoge…</option>
                      {[{ titulo: "Paquetes de bonos", ps: paquetes.filter((p) => !p.deTaquilla) }, { titulo: "Tarifas de taquilla", ps: paquetes.filter((p) => p.deTaquilla) }].map((g) => g.ps.length > 0 && (
                        <optgroup key={g.titulo} label={g.titulo}>
                          {g.ps.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                        </optgroup>
                      ))}
                    </select>
                    {c.p && !c.v && <span className="text-xs text-red-700">Sin valor vigente a esa fecha</span>}
                    <input aria-label="Descripción" className={`${campo} mt-1`} placeholder="Descripción (opcional)" value={l.descripcion} onChange={(e) => setLinea(i, { descripcion: e.target.value })} />
                  </td>
                  <td className="p-2"><input className={campo} inputMode="numeric" value={l.cantidad} onChange={(e) => setLinea(i, { cantidad: e.target.value.replace(/\D/g, "") })} /></td>
                  <td className="p-2">
                    <div className="flex">
                      <input aria-label="Descuento por bono" className="w-20 rounded-l border px-2 py-1 text-right text-sm" inputMode="decimal" placeholder="0" value={l.descValor} onChange={(e) => setLinea(i, { descValor: escribirDescuento(l.descTipo, e.target.value) })} />
                      <select aria-label="Tipo de descuento" className="rounded-r border border-l-0 px-1 py-1 text-sm" value={l.descTipo} onChange={(e) => setLinea(i, { descTipo: e.target.value as Descuento["tipo"], descValor: "" })}>
                        <option value="porcentaje">%</option>
                        <option value="pesos">$ c/u</option>
                      </select>
                    </div>
                    {c.errorDescuento && <span className="text-xs text-red-700">{c.errorDescuento}</span>}
                  </td>
                  <td className="p-2 text-right whitespace-nowrap">{c.v ? formatearCOP(c.parque * c.cantidad) : "—"}<div className="text-xs text-ranch-marron/50">{c.v ? <>{c.descuento > 0 && <s className="mr-1">{formatearCOP(c.v.valorParque)}</s>}{formatearCOP(c.parque)} c/u</> : ""}</div></td>
                  <td className="p-2 text-right whitespace-nowrap">{c.v ? formatearCOP(c.v.valorRestaurante * c.cantidad) : "—"}<div className="text-xs text-ranch-marron/50">{c.v ? `${formatearCOP(c.v.valorRestaurante)} c/u` : ""}</div></td>
                  <td className="p-2 text-right font-bold whitespace-nowrap">{c.v ? formatearCOP((c.parque + c.v.valorRestaurante) * c.cantidad) : "—"}</td>
                  <td className="p-2">{lineas.length > 1 && <button type="button" className="text-red-700" onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}>Quitar</button>}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ranch-marron/20 font-bold">
              <td className="p-2">Total · {formatearMiles(tot.cantidad)} bono(s)</td><td />
              <td className="p-2 whitespace-nowrap">{totalDescuento > 0 ? `− ${formatearCOP(totalDescuento)}` : ""}</td>
              <td className="p-2 text-right whitespace-nowrap">{formatearCOP(tot.parque)}</td>
              <td className="p-2 text-right whitespace-nowrap">{formatearCOP(tot.restaurante)}</td>
              <td className="p-2 text-right whitespace-nowrap">{formatearCOP(tot.total)}</td><td />
            </tr>
          </tfoot>
        </table>
      </div>
      <button type="button" className="mt-2 text-sm underline" onClick={() => setLineas((ls) => [...ls, LINEA_VACIA])}>+ Agregar paquete</button>

      <label className="mt-4 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={generarCxc} disabled={tot.parque === 0} onChange={(e) => { setCxc(e.target.checked); }} />
        <span>
          <b>Generar cuenta por cobrar</b>. Cuenta por cobrar: <b>{formatearCOP(tot.parque)}</b> (solo parque; el restaurante se cobra aparte), con vencimiento el día de la entrega.
          {tot.parque === 0 && <span className="block text-xs text-ranch-marron/60">Sin valor de parque que cobrar: no se genera.</span>}
          <span className="block text-xs text-ranch-marron/60">Desmárcalo si ya se cobró por fuera. Si la empresa tiene un anticipo, se cruza solo.</span>
        </span>
      </label>

      <label className="mt-3 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={conQr} onChange={(e) => setConQr(e.target.checked)} />
        <span>
          <b>Generar un QR por bono</b> para enviarlos por correo a la empresa. Se redimen solo escaneando, una vez cada uno.
          <span className="block text-xs text-ranch-marron/60">Desmárcalo si vas a entregar bonos impresos sin QR: esos se redimen por lote y fecha.</span>
        </span>
      </label>

      {msg && <p className="mt-3 rounded bg-red-50 p-2 text-sm text-red-800">{msg}</p>}
      <div className="mt-4 flex gap-3">
        <button disabled={ocupado || calc.some((c) => c.errorDescuento)} onClick={guardar} className="rounded bg-ranch-marron px-4 py-2 font-bold text-ranch-crema disabled:opacity-50">{ocupado ? "Guardando…" : "Registrar entrega"}</button>
        <Link href="/admin/bonos" className="px-3 py-2 underline">Cancelar</Link>
      </div>
    </main>
  );
}
