"use client";

// Planilla de alimentación por turno, en CUADRO: una fila por animal o grupo y una columna
// por alimento. La app trae lo TEÓRICO de la dieta en cada celda; el operario corrige lo
// real y marca la fila. Una fila marcada guarda todas sus celdas; solo se guarda lo marcado.
// Pensada para el celular en la pesebrera: la primera columna queda fija al desplazarse.

import { useCallback, useEffect, useMemo, useState } from "react";
import { cargarPlanilla, guardarPlanilla, type BloquePlanilla, type FilaPlanilla, type Planilla } from "./actions";
import { agruparPlanilla, categoriasDelCuadro, filtrarDestinos, redondear2 } from "@/lib/animales/planilla-cuadro";
import { parseNumero } from "@/lib/animales/dietas";
import { pluralizarUnidad } from "@/lib/animales/unidades";
import FueraDeDieta from "./FueraDeDieta";
import InputNumero from "@/components/InputNumero";
import { formatearNumero } from "@/lib/dinero/numero";

const input = "rounded-lg border border-ranch-marron/30 px-3 py-2 text-sm";
const boton = "rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema disabled:opacity-50";
const botonSec = "rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-xs font-semibold text-ranch-marron hover:bg-ranch-crema/60";
const card = "rounded-2xl border-2 border-ranch-marron/15 bg-white";
const th = "px-1.5 py-1 text-[11px] uppercase text-ranch-marron/60 align-bottom";

const nombreUnidad = pluralizarUnidad;
const numero = (n: number) => formatearNumero(n, { max: 2 });

export default function PlanillaAlimentacion({
  hoy, busy, correr, empleados, version, animales, alimentos, esSupervisor,
}: {
  hoy: string;
  busy: boolean;
  correr: (fn: () => Promise<{ ok: boolean; error?: string; aviso?: string }>, exito: string) => Promise<boolean>;
  empleados: { id: string; nombre: string }[];
  /** Cambia cuando algo se anula en la bitácora, para recargar. */
  version: number;
  animales: { id: string; nombre: string; categoria: string; cantidad: number }[];
  alimentos: { id: string; nombre: string; unidad_medida: string; equivalencia_g: number | null; costo_unitario: number | null; activo: boolean; consumo_en_unidad_compra: boolean }[];
  /** Solo un supervisor crea suplementos de varios días o los termina. */
  esSupervisor: boolean;
}) {
  const [fecha, setFecha] = useState(hoy);
  const [franja, setFranja] = useState<string>("07:00");
  const [planilla, setPlanilla] = useState<Planilla | null>(null);
  const [cargando, setCargando] = useState(false);
  // Lo real de cada celda (por turno y ración), y lo marcado / la nota de cada fila (por turno y destino).
  const [valores, setValores] = useState<Record<string, string>>({});
  const [marcadas, setMarcadas] = useState<Record<string, boolean>>({});
  const [notas, setNotas] = useState<Record<string, string>>({});
  // Bloques (heno): lo real TOTAL, si está marcado y su nota, por turno y bloque.
  const [valoresB, setValoresB] = useState<Record<string, string>>({});
  const [marcadasB, setMarcadasB] = useState<Record<string, boolean>>({});
  const [notasB, setNotasB] = useState<Record<string, string>>({});
  const [empleado, setEmpleado] = useState("");
  const [categoria, setCategoria] = useState("");
  const [busca, setBusca] = useState("");
  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);

  const recargar = useCallback(async (f: string) => {
    setCargando(true);
    const p = await cargarPlanilla(f);
    setCargando(false);
    setPlanilla(p);
    // Lo real arranca igual a lo teórico: si se dio lo que tocaba, basta el chulito.
    const nuevos: Record<string, string> = {};
    const nuevosB: Record<string, string> = {};
    for (const t of p.turnos) {
      for (const x of t.filas) nuevos[`${t.franja}|${x.racion_id}`] = x.sugerido;
      for (const b of t.bloques) nuevosB[`${t.franja}|${b.clave}`] = b.sugerido;
    }
    setValores(nuevos);
    setValoresB(nuevosB);
    setMarcadasB({});
    setNotasB({});
    setMarcadas({});
    setNotas({});
    setErrorLocal(null);
    if (p.turnos.length > 0 && !p.turnos.some((t) => t.franja === franja)) setFranja(p.turnos[0].franja);
  }, [franja]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void recargar(fecha); }, [fecha, version, recarga]);

  const turno = planilla?.turnos.find((t) => t.franja === franja) ?? null;
  const cuadro = useMemo(() => agruparPlanilla(turno?.filas ?? []), [turno]);
  const categorias = useMemo(() => [...new Set([...categoriasDelCuadro(cuadro.destinos), ...(turno?.bloques ?? []).map((b) => b.categoria)])].sort((a, b) => a.localeCompare(b, "es")), [cuadro, turno]);
  const bloques = useMemo(() => (turno?.bloques ?? []).filter((b) => !categoria || b.categoria === categoria), [turno, categoria]);
  const bloquesPend = bloques.filter((b) => b.pendientes > 0);
  const todosBloquesPend = (turno?.bloques ?? []).filter((b) => b.pendientes > 0);
  const visibles = useMemo(() => filtrarDestinos(cuadro.destinos, { categoria, busca }), [cuadro, categoria, busca]);
  // Solo las columnas de los alimentos que comen las filas que se ven, con su total teórico.
  const columnas = useMemo(() => cuadro.columnas
    .map((c) => {
      let total = 0;
      let usada = false;
      for (const d of visibles) for (const x of d.celdas[c.alimento_id] ?? []) { usada = true; total += parseNumero(x.sugerido) ?? 0; }
      const sinInventario = visibles.some((d) => (d.celdas[c.alimento_id] ?? []).some((x) => x.sinInventario && !x.registrado));
      return usada ? { ...c, totalTeorico: redondear2(total), sinInventario } : null;
    })
    .filter((c): c is NonNullable<typeof c> => c !== null), [cuadro, visibles]);

  const kb = (b: BloquePlanilla) => `${franja}|${b.clave}`;
  const k = (racionId: string) => `${franja}|${racionId}`;
  const kd = (destinoKey: string) => `${franja}|${destinoKey}`;
  const pendientesDe = (celdas: FilaPlanilla[][]) => celdas.flat().filter((x) => !x.registrado);
  const celdasDe = (d: (typeof cuadro.destinos)[number]) => Object.values(d.celdas);

  // Filas con algo por registrar (las ya registradas completas no se marcan).
  const conPendiente = useMemo(() => visibles.filter((d) => pendientesDe(celdasDe(d)).length > 0), [visibles]); // eslint-disable-line react-hooks/exhaustive-deps
  const todasConPendiente = useMemo(() => cuadro.destinos.filter((d) => pendientesDe(celdasDe(d)).length > 0), [cuadro]); // eslint-disable-line react-hooks/exhaustive-deps
  const marcadasLista = todasConPendiente.filter((d) => marcadas[kd(d.key)]);
  const entregas = marcadasLista.reduce((t, d) => t + pendientesDe(celdasDe(d)).length, 0);

  const bloquesMarcados = todosBloquesPend.filter((b) => marcadasB[kb(b)]);
  const marcarBloques = (v: boolean) =>
    setMarcadasB((prev) => {
      const n = { ...prev };
      for (const b of bloquesPend) n[kb(b)] = v;
      return n;
    });
  const marcarVisibles = (v: boolean) =>
    setMarcadas((prev) => {
      const n = { ...prev };
      for (const d of conPendiente) n[kd(d.key)] = v;
      return n;
    });

  const cambiarValor = (racionId: string, destinoKey: string, v: string) => {
    setValores((prev) => ({ ...prev, [k(racionId)]: v }));
    // Cambiar el número ya es confirmar la fila.
    setMarcadas((prev) => ({ ...prev, [kd(destinoKey)]: true }));
  };

  // Lo que se va a dar, por alimento, de las filas marcadas.
  const totalMarcado = (alimentoId: string) => {
    let t = 0;
    for (const d of marcadasLista) for (const x of d.celdas[alimentoId] ?? []) if (!x.registrado) t += parseNumero(valores[k(x.racion_id)]) ?? 0;
    return redondear2(t);
  };

  async function guardar() {
    const bloquesEnvio: { categoria: string; alimento_id: string; cantidad: string; nota: string | null }[] = [];
    for (const b of bloquesMarcados) {
      const v = valoresB[kb(b)] ?? "";
      if (parseNumero(v) === null) {
        setErrorLocal(`${b.alimento} · ${b.categoria}: escriba la cantidad real total (0 si no se dio nada).`);
        return;
      }
      const nota = notasB[kb(b)]?.trim() || null;
      bloquesEnvio.push({ categoria: b.categoria, alimento_id: b.alimento_id, cantidad: v, nota: nota && v.trim() !== b.sugerido ? nota : null });
    }
    const filas: { racion_id: string; cantidad: string; nota: string | null }[] = [];
    for (const d of marcadasLista) {
      const nota = notas[kd(d.key)]?.trim() || null;
      for (const x of pendientesDe(celdasDe(d))) {
        const v = valores[k(x.racion_id)] ?? "";
        if (parseNumero(v) === null) {
          setErrorLocal(`${d.destino} · ${x.alimento}: escriba la cantidad real (0 si no se dio nada).`);
          return;
        }
        filas.push({ racion_id: x.racion_id, cantidad: v, nota: nota && v.trim() !== x.sugerido ? nota : null });
      }
    }
    setErrorLocal(null);
    const ok = await correr(
      () => guardarPlanilla({ fecha, franja, empleado_id: empleado || null, filas, bloques: bloquesEnvio }),
      `Turno guardado: ${marcadasLista.length + bloquesEnvio.length} fila(s), ${filas.length} entrega(s) y ${bloquesEnvio.length} bloque(s).`,
    );
    if (ok) await recargar(fecha);
  }

  return (
    <section className={`mb-4 ${card} p-3 sm:p-4`}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-bold text-ranch-marron">Planilla de alimentación</h2>
          <p className="text-xs text-ranch-marron/55">
            Una fila por animal o grupo. Corrija lo real que se dio y marque la fila; solo se guarda lo marcado.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input type="date" className={input} max={hoy} value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />
          <select className={input} value={empleado} onChange={(e) => setEmpleado(e.target.value)}>
            <option value="">¿Quién alimentó? (opcional)</option>
            {empleados.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
        </div>
      </div>

      <FueraDeDieta hoy={hoy} fechaPlanilla={fecha} busy={busy} correr={correr} animales={animales} alimentos={alimentos} version={version} esSupervisor={esSupervisor} onCambio={() => setRecarga((n) => n + 1)} />

      {planilla && !planilla.ok && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{planilla.error}</p>}

      <div className="mb-3 flex flex-wrap gap-2">
        {planilla?.turnos.map((t) => {
          const hechas = t.filas.filter((x) => x.registrado).length + t.bloques.filter((b) => b.pendientes === 0).length;
          const activo = t.franja === franja;
          return (
            <button
              key={t.franja}
              onClick={() => setFranja(t.franja)}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ${activo ? "bg-ranch-marron text-ranch-crema" : "border border-ranch-marron/30 text-ranch-marron"}`}
            >
              {t.etiqueta} <span className={`ml-1 text-xs ${activo ? "text-ranch-crema/80" : "text-ranch-marron/50"}`}>{hechas}/{t.filas.length + t.bloques.length}</span>
            </button>
          );
        })}
        {cargando && <span className="self-center text-xs text-ranch-marron/50">Cargando…</span>}
      </div>

      {turno && (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <select className={input} value={categoria} onChange={(e) => setCategoria(e.target.value)} aria-label="Filtrar por categoría">
              <option value="">Todas las categorías</option>
              {categorias.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input className={`${input} w-44`} placeholder="Buscar por nombre…" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <button className={botonSec} disabled={conPendiente.length + bloquesPend.length === 0} onClick={() => { marcarVisibles(true); marcarBloques(true); }}>Marcar todo ({conPendiente.length + bloquesPend.length})</button>
            <button className={botonSec} disabled={conPendiente.length + bloquesPend.length === 0} onClick={() => { marcarVisibles(false); marcarBloques(false); }}>Quitar marcas</button>
            <span className="text-xs text-ranch-marron/50">{visibles.length} de {cuadro.destinos.length} filas</span>
          </div>

          {bloques.length > 0 && (
            <div className="mb-2 overflow-hidden rounded-xl border-2 border-ranch-marron/20 bg-ranch-crema/40">
              {bloques.map((b) => {
                const marcado = !!marcadasB[kb(b)];
                const v = valoresB[kb(b)] ?? "";
                const distinto = v.trim() !== b.sugerido;
                return (
                  <div key={b.clave} className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-ranch-marron/10 px-3 py-2 last:border-b-0 ${marcado ? "bg-ranch-crema" : ""}`}>
                    {b.registrado
                      ? <span className="w-4 text-center text-ranch-verde">✔</span>
                      : <input type="checkbox" aria-label={`Confirmar ${b.alimento} ${b.categoria}`} checked={marcado} onChange={(e) => setMarcadasB((p) => ({ ...p, [kb(b)]: e.target.checked }))} />}
                    <span className="text-sm font-bold text-ranch-marron">{b.alimento} · {b.categoria} <span className="text-xs font-normal text-ranch-marron/60">({b.animales} {b.animales === 1 ? "animal" : "animales"})</span></span>
                    {b.registrado ? (
                      <span className="text-sm font-semibold text-ranch-marron">
                        {b.registrado.realTexto}
                        <span className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] ${b.registrado.estado === "realizada" ? "bg-ranch-verde/15 text-ranch-verde" : b.registrado.estado === "parcial" ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>{b.registrado.estado}</span>
                      </span>
                    ) : (
                      <>
                        <span className="text-xs text-ranch-marron/70">
                          teórico: {b.sinInventario ? <span className="font-semibold text-red-600">sin inventario</span> : <strong>{b.teoricoTexto}</strong>}
                          {b.pendientes < b.animales && ` (${b.pendientes} pendientes)`}
                        </span>
                        <span className="flex items-center gap-1">
                          <InputNumero
                            decimales={2}
                            className={`w-24 rounded border px-1.5 py-1 text-right text-sm ${b.sinInventario ? "border-red-300 bg-red-50 text-red-700" : b.faltaEnBodega ? "border-red-400 text-red-700" : distinto ? "border-amber-400 bg-amber-50" : "border-ranch-marron/30"}`}
                            aria-label={`Real total de ${b.alimento} ${b.categoria}`}
                            title={b.sinInventario ? `Sin inventario de ${b.alimento}` : b.faltaEnBodega ? "No alcanza en bodega" : undefined}
                            value={v}
                            onChange={(t) => { setValoresB((p) => ({ ...p, [kb(b)]: t })); setMarcadasB((p) => ({ ...p, [kb(b)]: true })); }}
                          />
                          <span className="text-xs text-ranch-marron/60">{nombreUnidad(b.unidad, parseNumero(v) ?? 0)}</span>
                        </span>
                        {b.bodegaTexto !== null && <span className="text-[11px] text-ranch-marron/50">bodega: {b.bodegaTexto}</span>}
                        {marcado && (
                          <input
                            className="w-44 rounded border border-ranch-marron/20 px-1.5 py-1 text-xs" placeholder="Nota (si cambió algo)"
                            value={notasB[kb(b)] ?? ""} onChange={(e) => setNotasB((p) => ({ ...p, [kb(b)]: e.target.value }))}
                          />
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {columnas.some((c) => c.sinInventario) && (
            <p className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              <strong>No hay inventario de {columnas.filter((c) => c.sinInventario).map((c) => c.alimento).join(", ")}</strong>: no se le puede dar, por eso sale en 0.
              Cuando se registre la entrada (compra) vuelve a salir lo de la dieta.
            </p>
          )}
          <div className="max-h-[70vh] overflow-auto rounded-xl border border-ranch-marron/10">
            <table className="min-w-max border-separate border-spacing-0 text-left text-xs uppercase leading-tight whitespace-nowrap">
              <thead>
                <tr className="bg-ranch-crema">
                  <th className={`${th} sticky left-0 top-0 z-30 min-w-[8rem] border-r border-ranch-marron/10 bg-ranch-crema`}>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox" aria-label="Marcar todas las filas que se ven"
                        checked={conPendiente.length > 0 && conPendiente.every((d) => marcadas[kd(d.key)])}
                        onChange={(e) => marcarVisibles(e.target.checked)}
                        disabled={conPendiente.length === 0}
                      />
                      Animal / grupo
                    </label>
                  </th>
                  {columnas.map((c) => (
                    <th key={c.alimento_id} className={`${th} sticky top-0 z-20 min-w-[4.5rem] bg-ranch-crema text-center`}>
                      <span className="leading-tight">{c.alimento}</span>
                      <span className="ml-1 text-[10px] font-normal normal-case text-ranch-marron/55">
                        {c.sinInventario ? <span className="font-semibold text-red-600">sin inventario</span> : <>{numero(c.totalTeorico)} {nombreUnidad(c.unidad, c.totalTeorico)}</>}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibles.map((d) => {
                  const pend = pendientesDe(celdasDe(d));
                  const completa = pend.length === 0;
                  const marcada = !!marcadas[kd(d.key)];
                  return (
                    <tr key={d.key} className={marcada ? "bg-ranch-crema/50" : completa ? "bg-ranch-verde/5" : ""}>
                      <td className={`sticky left-0 z-10 min-w-[8rem] border-r border-t border-ranch-marron/10 px-1.5 py-0.5 ${marcada ? "bg-ranch-crema" : completa ? "bg-green-50" : "bg-white"}`}>
                        <label className="flex items-center gap-2">
                          {completa
                            ? <span className="w-4 text-center text-ranch-verde">✔</span>
                            : <input type="checkbox" aria-label={`Confirmar ${d.destino}`} checked={marcada} onChange={(e) => setMarcadas((p) => ({ ...p, [kd(d.key)]: e.target.checked }))} />}
                          <span className="whitespace-nowrap text-xs font-semibold text-ranch-marron">{d.destino}</span>
                        </label>
                        {marcada && !completa && (
                          <input
                            className="mt-0.5 w-full rounded border border-ranch-marron/20 px-1.5 py-0.5 text-[11px]"
                            placeholder="Nota (si cambió algo)"
                            value={notas[kd(d.key)] ?? ""}
                            onChange={(e) => setNotas((p) => ({ ...p, [kd(d.key)]: e.target.value }))}
                          />
                        )}
                      </td>
                      {columnas.map((c) => {
                        const celdas = d.celdas[c.alimento_id];
                        if (!celdas) return <td key={c.alimento_id} className="border-t border-ranch-marron/10 bg-gray-100" aria-label="sin ración" />;
                        return (
                          <td key={c.alimento_id} className="border-t border-ranch-marron/10 px-1 py-0.5 text-center align-middle">
                            {celdas.map((x) => {
                              const marca = x.suplemento ? "rounded-md border border-amber-400 bg-amber-50 p-0.5" : "";
                              const titulo = x.suplemento ? `Fuera de dieta: ${x.detalleSuplemento ?? ""}` : x.consumoLibre ? "Consumo libre: una vez al día" : undefined;
                              if (x.registrado) {
                                const r = x.registrado;
                                return (
                                  <div key={x.racion_id} className={`text-xs font-semibold text-ranch-marron ${marca}`} title={[titulo, r.motivo].filter(Boolean).join(" · ") || undefined}>
                                    {r.realTexto}
                                    <span className={`ml-1 rounded-full px-1.5 py-0.5 text-[9px] ${r.estado === "realizada" ? "bg-ranch-verde/15 text-ranch-verde" : r.estado === "parcial" ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>
                                      {r.automatico ? "auto" : r.estado}
                                    </span>
                                  </div>
                                );
                              }
                              const v = valores[k(x.racion_id)] ?? "";
                              const distinto = v.trim() !== x.sugerido;
                              return (
                                <div key={x.racion_id} className={marca} title={titulo}>
                                  {x.suplemento && <span className="ml-2 text-[8px] font-bold uppercase leading-none text-amber-700">+ extra</span>}
                                  <InputNumero
                                    decimales={2}
                                    className={`h-7 w-16 rounded border px-1 py-0 text-right text-sm ${x.sinInventario ? "border-red-300 bg-red-50 text-red-700" : x.faltaEnBodega ? "border-red-400 text-red-700" : distinto ? "border-amber-400 bg-amber-50" : "border-ranch-marron/30"}`}
                                    title={x.sinInventario ? `Sin inventario de ${x.alimento}: no se le puede dar` : x.faltaEnBodega ? "No alcanza en bodega" : undefined}
                                    aria-label={`${d.destino} ${x.alimento}`}
                                    value={v}
                                    onChange={(t) => cambiarValor(x.racion_id, d.key, t)}
                                  />
                                </div>
                              );
                            })}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
                {visibles.length === 0 && (
                  <tr><td className="px-3 py-4 text-sm text-ranch-marron/50" colSpan={columnas.length + 1}>Ninguna fila coincide con el filtro.</td></tr>
                )}
              </tbody>
              <tfoot>
                <tr className="bg-ranch-crema">
                  <td className="sticky bottom-0 left-0 z-20 border-r border-t border-ranch-marron/10 bg-ranch-crema px-1.5 py-0.5 text-[11px] font-bold uppercase text-ranch-marron/70">Se va a dar</td>
                  {columnas.map((c) => {
                    const t = totalMarcado(c.alimento_id);
                    return (
                      <td key={c.alimento_id} className="sticky bottom-0 z-10 border-t border-ranch-marron/10 bg-ranch-crema px-1 py-0.5 text-center text-[11px] font-semibold text-ranch-marron">
                        {t > 0 ? `${numero(t)} ${nombreUnidad(c.unidad, t)}` : "—"}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}

      {errorLocal && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{errorLocal}</p>}

      {turno && todasConPendiente.length + todosBloquesPend.length === 0 && (
        <p className="mt-3 text-sm font-semibold text-ranch-verde">Este turno ya quedó registrado completo.</p>
      )}
      {turno && todasConPendiente.length + todosBloquesPend.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button className={boton} disabled={busy || marcadasLista.length + bloquesMarcados.length === 0} onClick={guardar}>
            Guardar {marcadasLista.length + bloquesMarcados.length} de {todasConPendiente.length + todosBloquesPend.length} filas
          </button>
          {entregas > 0 && <span className="text-xs text-ranch-marron/60">{entregas} entrega(s)</span>}
          <span className="text-xs text-ranch-marron/50">Si no se dio nada, escriba 0. Lo guardado descuenta de bodega. Borde rojo: no alcanza en bodega.</span>
        </div>
      )}
    </section>
  );
}
