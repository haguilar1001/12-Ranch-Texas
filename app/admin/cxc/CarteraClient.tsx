"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { guardarCliente, crearCuentaManual, anularCuenta, registrarAbono, anularAbono, type EntradaCliente } from "./actions";
import { EDADES, sumarDias, type Edad } from "@/lib/cxc/cxc";
import type { CuentaVista } from "@/lib/cxc/cxc-bd";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import { fechaAMD } from "@/lib/tiempo";

interface ClienteFila { id: string; nombre: string; nit: string | null; tipo: string; plazo: number; activo: boolean; saldo: number; vencido: number; cuentas: number; aFavor: number; masVieja: string | null }
interface Detalle {
  cliente: { id: string; nombre: string; nit: string | null; tipo: string; plazo: number; contacto: string | null; telefono: string | null; email: string | null; observaciones: string | null; activo: boolean };
  cuentas: CuentaVista[];
  abonos: { id: string; fecha: string; valor: number; aplicado: number; cuenta: string | null; referencia: string | null; anulado: boolean; motivo: string | null }[];
}
const TIPOS: [EntradaCliente["tipo"], string][] = [["empresa", "Empresa"], ["caja_compensacion", "Caja de compensación"], ["colegio", "Colegio"], ["plataforma", "Plataforma / web"], ["arrendatario", "Arrendatario"], ["persona", "Persona"], ["otro", "Otro"]];
const ORIGEN: Record<string, string> = { taquilla: "Taquilla", arriendo: "Arriendo", manual: "Cuenta de cobro", bonos: "Bonos empresariales" };

export default function CarteraClient({ hoy, edadInicial, resumen, clientes, cuentasPendientes, cuentasTesoreria, lineas, detalle }: {
  hoy: string; edadInicial: string | null; resumen: { total: number; vencido: number; aFavor: number; edades: Record<Edad, { n: number; total: number }> };
  clientes: ClienteFila[]; cuentasPendientes: CuentaVista[]; cuentasTesoreria: { id: string; nombre: string }[]; lineas: string[]; detalle: Detalle | null;
}) {
  const router = useRouter();
  const [edadSel, setEdadSel] = useState<Edad | null>(EDADES.some((e) => e.id === edadInicial) ? (edadInicial as Edad) : null);
  const [busca, setBusca] = useState("");
  const [panel, setPanel] = useState<"abono" | "cuenta" | "cliente" | "nuevo" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [anulando, setAnulando] = useState<{ id: string; tipo: "cuenta" | "abono"; motivo: string } | null>(null);
  const c0 = detalle?.cliente;
  const [fc, setFc] = useState({ nombre: c0?.nombre ?? "", nit: c0?.nit ?? "", tipo: (c0?.tipo ?? "empresa") as EntradaCliente["tipo"], plazo: String(c0?.plazo ?? 30), contacto: c0?.contacto ?? "", telefono: c0?.telefono ?? "", email: c0?.email ?? "", observaciones: c0?.observaciones ?? "", activo: c0?.activo ?? true });
  const [fa, setFa] = useState({ fecha: hoy, valor: "", cuenta: cuentasTesoreria[0]?.id ?? "", referencia: "", observacion: "" });
  const [fk, setFk] = useState({ fecha: hoy, vence: sumarDias(hoy, c0?.plazo ?? 30), concepto: "", valor: "", linea: "" });

  async function correr(p: Promise<{ ok: boolean; error?: string; aviso?: string }>, ok: string) {
    setOcupado(true);
    const r = await p;
    setOcupado(false);
    if (r.ok) { setMsg({ ok: true, t: r.aviso ? `${ok} ${r.aviso}` : ok }); setPanel(null); setAnulando(null); router.refresh(); }
    else setMsg({ ok: false, t: r.error ?? "Error" });
  }
  const datosCliente = (): EntradaCliente => ({ ...fc, plazo: Number(fc.plazo) || 0 });

  const lista = clientes.filter((c) => (c.saldo > 0 || c.aFavor > 0 || busca) && (!busca || `${c.nombre} ${c.nit ?? ""}`.toLowerCase().includes(busca.toLowerCase())));
  const porEdad = edadSel ? cuentasPendientes.filter((c) => c.edad === edadSel) : [];
  const campo = "w-full rounded border px-2 py-1 text-sm";

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Cuentas por cobrar</h1>
        <span className="flex gap-3 text-sm"><Link href="/admin/cxc/arriendos" className="underline">Arriendos</Link><Link href="/admin/cxc/revisar" className="underline">Ventas por revisar</Link></span>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">Lo que nos deben: ventas a crédito de la taquilla (eventos, convenios, colegios), arriendos y cuentas de cobro. Un abono se cruza primero con lo más viejo; si sobra, queda a favor del cliente.</p>

      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-ranch-marron p-4 text-ranch-crema"><p className="text-xs uppercase opacity-70">Nos deben</p><p className="text-3xl font-black">{formatearCOP(resumen.total)}</p></div>
        <div className={`rounded-2xl border-2 p-4 ${resumen.vencido ? "border-red-300 bg-red-50" : "border-ranch-marron/15 bg-white"}`}><p className="text-xs uppercase text-ranch-marron/60">Vencido</p><p className="text-3xl font-black text-ranch-marron">{formatearCOP(resumen.vencido)}</p></div>
        <div className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4"><p className="text-xs uppercase text-ranch-marron/60">Anticipos a favor de clientes</p><p className="text-3xl font-black text-ranch-marron">{formatearCOP(resumen.aFavor)}</p></div>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {EDADES.map((e) => (
          <button key={e.id} onClick={() => setEdadSel(edadSel === e.id ? null : e.id)} className={`rounded-xl border-2 p-2 text-left ${e.clase} ${edadSel === e.id ? "ring-2 ring-ranch-marron" : ""}`}>
            <p className="text-xs font-semibold uppercase">{e.label}</p><p className="text-lg font-black">{formatearCOP(resumen.edades[e.id].total)}</p><p className="text-xs">{resumen.edades[e.id].n} cuenta(s)</p>
          </button>
        ))}
      </div>
      {msg && <p className={`mb-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

      {edadSel && (
        <section className="mb-4 overflow-x-auto rounded-2xl border-2 border-ranch-marron/15 bg-white p-3">
          <h2 className="mb-2 font-bold text-ranch-marron">{EDADES.find((e) => e.id === edadSel)?.label}</h2>
          <table className="w-full text-xs uppercase leading-tight whitespace-nowrap"><tbody>
            {porEdad.map((c) => (
              <tr key={c.id} className="border-t border-ranch-marron/10">
                <td className="py-0.5"><Link href={`?cliente=${c.clienteId}`} className="font-semibold underline">{c.cliente}</Link><span className="ml-2 text-xs text-ranch-marron/60">N.° {c.numero} · {c.concepto}</span></td>
                <td className="text-xs">vence {fechaAMD(c.vence)}{c.diasVencida > 0 && <span className="ml-2 text-red-700">hace {c.diasVencida} días</span>}</td>
                <td className="text-right font-bold">{formatearCOP(c.saldo)}</td>
              </tr>
            ))}
          </tbody></table>
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <section className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-3 lg:col-span-2">
          <div className="mb-2 flex items-center gap-2">
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente o NIT…" className="sin-mayusculas flex-1 rounded border px-2 py-1 text-sm" />
            <button onClick={() => { setPanel("nuevo"); setFc({ nombre: "", nit: "", tipo: "empresa", plazo: "30", contacto: "", telefono: "", email: "", observaciones: "", activo: true }); }} className="rounded-lg bg-ranch-marron px-3 py-1 text-sm font-semibold text-ranch-crema">+ Cliente</button>
          </div>
          {panel === "nuevo" && formCliente(null)}
          <table className="w-full text-xs uppercase leading-tight whitespace-nowrap"><tbody>
            {lista.map((c) => (
              <tr key={c.id} className={`border-t border-ranch-marron/10 ${detalle?.cliente.id === c.id ? "bg-ranch-dorado/15" : ""}`}>
                <td className="py-0.5"><Link href={`?cliente=${c.id}`} className="font-semibold hover:underline">{c.nombre}</Link><span className="ml-2 text-xs text-ranch-marron/50">{c.nit ?? "sin NIT"} · {c.cuentas} cuenta(s){c.aFavor > 0 && <span className="text-ranch-verde"> · a favor {formatearCOP(c.aFavor)}</span>}</span></td>
                <td className="text-right"><b>{formatearCOP(c.saldo)}</b>{c.vencido > 0 && <span className="ml-2 text-xs text-red-700">vencido {formatearCOP(c.vencido)}</span>}</td>
              </tr>
            ))}
            {!lista.length && <tr><td className="py-0.5 text-ranch-marron/40 normal-case">Nadie debe nada. Busca un cliente o créalo para registrarle una cuenta o un anticipo.</td></tr>}
          </tbody></table>
        </section>

        <section className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4 lg:col-span-3">
          {!detalle ? <p className="text-sm text-ranch-marron/50">Escoge un cliente para ver sus cuentas, registrar un abono o un anticipo, o crearle una cuenta de cobro.</p> : (() => {
            const saldo = detalle.cuentas.filter((c) => c.estado === "pendiente").reduce((t, c) => t + c.saldo, 0);
            const aFavor = detalle.abonos.filter((a) => !a.anulado).reduce((t, a) => t + a.valor - a.aplicado, 0);
            return (
              <>
                <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-xl font-black text-ranch-marron">{detalle.cliente.nombre}</h2>
                    <p className="text-xs text-ranch-marron/60">NIT {detalle.cliente.nit ?? "—"} · {TIPOS.find((t) => t[0] === detalle.cliente.tipo)?.[1]} · plazo {detalle.cliente.plazo} días{detalle.cliente.telefono ? ` · ${detalle.cliente.telefono}` : ""}</p>
                  </div>
                  <div className="text-right"><p className="text-xs uppercase text-ranch-marron/50">Debe</p><p className="text-2xl font-black text-ranch-marron">{formatearCOP(saldo)}</p>{aFavor > 0 && <p className="text-xs text-ranch-verde">A favor {formatearCOP(aFavor)}</p>}</div>
                </div>
                <div className="mb-3 flex flex-wrap gap-2">
                  <button onClick={() => setPanel(panel === "abono" ? null : "abono")} className="rounded-lg bg-ranch-verde px-3 py-1.5 text-sm font-semibold text-white">💰 Registrar pago o anticipo</button>
                  <button onClick={() => setPanel(panel === "cuenta" ? null : "cuenta")} className="rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-sm">🧾 Nueva cuenta de cobro</button>
                  <button onClick={() => setPanel(panel === "cliente" ? null : "cliente")} className="rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-sm">✏️ Datos del cliente</button>
                </div>
                {panel === "abono" && (
                  <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl bg-ranch-crema/60 p-3 sm:grid-cols-4">
                    <label className="text-xs">Fecha<input type="date" value={fa.fecha} max={hoy} onChange={(e) => setFa({ ...fa, fecha: e.target.value })} className={campo} /></label>
                    <label className="text-xs">Valor<input value={fa.valor ? formatearMiles(parseCOP(fa.valor)) : ""} onChange={(e) => setFa({ ...fa, valor: e.target.value })} inputMode="numeric" placeholder={saldo ? formatearMiles(saldo) : "0"} className={`${campo} text-right`} /></label>
                    {cuentasTesoreria.length > 0 && <label className="text-xs">Entró a<select value={fa.cuenta} onChange={(e) => setFa({ ...fa, cuenta: e.target.value })} className={campo}>{cuentasTesoreria.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>}
                    <label className="text-xs">Referencia<input value={fa.referencia} onChange={(e) => setFa({ ...fa, referencia: e.target.value })} className={campo} /></label>
                    <div className="col-span-2 flex items-end gap-2 sm:col-span-4">
                      <button disabled={ocupado} onClick={() => correr(registrarAbono({ clienteId: detalle.cliente.id, fecha: fa.fecha, valor: parseCOP(fa.valor) || saldo, cuentaId: fa.cuenta || null, referencia: fa.referencia }), "Pago registrado.")} className="rounded-lg bg-ranch-verde px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">Registrar</button>
                      <span className="text-xs text-ranch-marron/60">Se cruza con las cuentas más viejas; lo que sobre queda como anticipo.{!cuentasTesoreria.length && " Sin cuentas en Tesorería: no se suma a ninguna caja."}</span>
                    </div>
                  </div>
                )}
                {panel === "cuenta" && (
                  <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl bg-ranch-crema/60 p-3 sm:grid-cols-4">
                    <label className="text-xs sm:col-span-2">Concepto<input value={fk.concepto} onChange={(e) => setFk({ ...fk, concepto: e.target.value })} placeholder="EVENTO DÍA DE LA FAMILIA" className={campo} /></label>
                    <label className="text-xs">Valor<input value={fk.valor ? formatearMiles(parseCOP(fk.valor)) : ""} onChange={(e) => setFk({ ...fk, valor: e.target.value })} inputMode="numeric" className={`${campo} text-right`} /></label>
                    <label className="text-xs">Fecha<input type="date" value={fk.fecha} max={hoy} onChange={(e) => setFk({ ...fk, fecha: e.target.value, vence: sumarDias(e.target.value, detalle.cliente.plazo) })} className={campo} /></label>
                    <label className="text-xs">Vence<input type="date" value={fk.vence} min={fk.fecha} onChange={(e) => setFk({ ...fk, vence: e.target.value })} className={campo} /></label>
                    <label className="text-xs sm:col-span-2">¿También es una venta? (línea)<select value={fk.linea} onChange={(e) => setFk({ ...fk, linea: e.target.value })} className={campo}><option value="">No: ya está registrada como venta</option>{lineas.map((l) => <option key={l} value={l}>{l}</option>)}</select></label>
                    <div className="flex items-end"><button disabled={ocupado} onClick={() => correr(crearCuentaManual({ clienteId: detalle.cliente.id, fecha: fk.fecha, vence: fk.vence, concepto: fk.concepto, valor: parseCOP(fk.valor), linea: fk.linea }), "Cuenta de cobro creada.")} className="rounded-lg bg-ranch-marron px-4 py-1.5 text-sm font-semibold text-ranch-crema disabled:opacity-40">Crear</button></div>
                    <p className="col-span-2 text-xs text-ranch-marron/60 sm:col-span-4">Las ventas a crédito de la taquilla y los arriendos crean su cuenta solos: esto es para lo demás.</p>
                  </div>
                )}
                {panel === "cliente" && formCliente(detalle.cliente.id)}

                <h3 className="mb-1 mt-2 text-sm font-bold uppercase text-ranch-marron/60">Cuentas</h3>
                <table className="mb-4 w-full text-xs uppercase leading-tight whitespace-nowrap"><tbody>
                  {detalle.cuentas.map((c) => (
                    <tr key={c.id} className={`border-t border-ranch-marron/10 ${c.estado !== "pendiente" ? "text-ranch-marron/50" : ""}`}>
                      <td className="py-0.5">N.° {c.numero} · {c.concepto}<span className="ml-2 text-xs">{ORIGEN[c.origen]} · {fechaAMD(c.fecha)} · vence {fechaAMD(c.vence)}{c.estado === "pendiente" && c.diasVencida > 0 && <b className="text-red-700"> · vencida {c.diasVencida} días</b>}</span></td>
                      <td className="text-right text-xs">{formatearCOP(c.valor)}{c.abonado > 0 && <span className="ml-2 text-ranch-verde">abonado {formatearCOP(c.abonado)}</span>}</td>
                      <td className="text-right font-bold">{c.estado === "pagada" ? <span className="text-ranch-verde">Pagada</span> : formatearCOP(c.saldo)}</td>
                      <td className="w-36 text-right">{c.estado === "pendiente" && c.origen !== "taquilla" && c.origen !== "bonos" && anularBoton(c.id, "cuenta")}</td>
                    </tr>
                  ))}
                  {!detalle.cuentas.length && <tr><td className="py-0.5 text-ranch-marron/40 normal-case">Sin cuentas.</td></tr>}
                </tbody></table>
                <h3 className="mb-1 text-sm font-bold uppercase text-ranch-marron/60">Pagos y anticipos</h3>
                <table className="w-full text-xs uppercase leading-tight whitespace-nowrap"><tbody>
                  {detalle.abonos.map((a) => (
                    <tr key={a.id} className={`border-t border-ranch-marron/10 ${a.anulado ? "text-ranch-marron/40 line-through" : ""}`}>
                      <td className="py-0.5">{a.fecha}<span className="ml-2 text-xs">{a.cuenta ?? "sin cuenta"}{a.referencia ? ` · ${a.referencia}` : ""}{a.anulado && ` · ${a.motivo}`}</span></td>
                      <td className="text-right">{formatearCOP(a.valor)}{!a.anulado && a.valor > a.aplicado && <span className="ml-2 text-xs text-ranch-verde">a favor {formatearCOP(a.valor - a.aplicado)}</span>}</td>
                      <td className="w-36 text-right">{!a.anulado && anularBoton(a.id, "abono")}</td>
                    </tr>
                  ))}
                  {!detalle.abonos.length && <tr><td className="py-0.5 text-ranch-marron/40 normal-case">Sin pagos.</td></tr>}
                </tbody></table>
              </>
            );
          })()}
        </section>
      </div>
    </main>
  );

  function anularBoton(id: string, tipo: "cuenta" | "abono") {
    if (anulando?.id !== id) return <button onClick={() => setAnulando({ id, tipo, motivo: "" })} className="rounded border border-red-300 px-2 py-0.5 text-xs text-red-600">Anular</button>;
    return (
      <span className="flex justify-end gap-1 no-underline">
        <input autoFocus value={anulando.motivo} onChange={(e) => setAnulando({ ...anulando, motivo: e.target.value })} placeholder="Motivo" className="w-20 rounded border px-1 py-0.5 text-xs" />
        <button onClick={() => correr(tipo === "cuenta" ? anularCuenta(id, anulando.motivo) : anularAbono(id, anulando.motivo), "Anulado.")} className="rounded bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">OK</button>
        <button onClick={() => setAnulando(null)} className="rounded border px-1.5 py-0.5 text-xs">✕</button>
      </span>
    );
  }

  function formCliente(id: string | null) {
    return (
      <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl bg-ranch-crema/60 p-3">
        <label className="col-span-2 text-xs">Nombre o razón social<input value={fc.nombre} onChange={(e) => setFc({ ...fc, nombre: e.target.value })} className={campo} /></label>
        <label className="text-xs">NIT<input value={fc.nit} onChange={(e) => setFc({ ...fc, nit: e.target.value })} className={campo} /></label>
        <label className="text-xs">Tipo<select value={fc.tipo} onChange={(e) => setFc({ ...fc, tipo: e.target.value as EntradaCliente["tipo"] })} className={campo}>{TIPOS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="text-xs">Plazo (días)<input value={fc.plazo} onChange={(e) => setFc({ ...fc, plazo: e.target.value })} inputMode="numeric" className={campo} /></label>
        <label className="text-xs">Contacto<input value={fc.contacto} onChange={(e) => setFc({ ...fc, contacto: e.target.value })} className={campo} /></label>
        <label className="text-xs">Teléfono<input value={fc.telefono} onChange={(e) => setFc({ ...fc, telefono: e.target.value })} className={campo} /></label>
        <label className="text-xs">Correo<input type="email" value={fc.email} onChange={(e) => setFc({ ...fc, email: e.target.value })} className={campo} /></label>
        <label className="col-span-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={fc.activo} onChange={(e) => setFc({ ...fc, activo: e.target.checked })} />Activo</label>
        <div className="col-span-2 flex justify-end gap-2">
          <button onClick={() => setPanel(null)} className="rounded-lg border px-3 py-1 text-sm">Cancelar</button>
          <button disabled={ocupado} onClick={() => correr(guardarCliente(id, datosCliente()), "Cliente guardado.")} className="rounded-lg bg-ranch-marron px-4 py-1 text-sm font-semibold text-ranch-crema">Guardar</button>
        </div>
      </div>
    );
  }
}
