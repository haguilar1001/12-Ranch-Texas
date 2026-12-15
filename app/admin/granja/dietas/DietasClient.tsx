"use client";

// Cuadro de dietas. Una fila por animal o grupo, una columna por alimento, y cada celda es la
// cantidad DIARIA por cabeza. Se edita en lote y se guarda con una fecha "vigente desde":
// la dieta vieja se cierra el día anterior y la nueva empieza ese día (nada se borra).

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { guardarDietas } from "./actions";
import { parseNumero, totalColumnaBase } from "@/lib/animales/dietas";
import InputNumero from "@/components/InputNumero";
import { textoCompra, textoPeso } from "@/lib/animales/unidades";

export interface ColumnaVista { alimento_id: string; nombre: string; unidad: string; consumoLibre: boolean; franjas: string[] }
export interface CeldaVista { valor: number; texto: string; raciones: number; grupal: boolean }
interface FilaVista { id: string; nombre: string; cabezas: number; recinto: string | null; sinDieta?: boolean; dietaDesde?: string | null }
interface AlimentoOpcion {
  id: string; nombre: string; unidad_medida: string; equivalencia_g: number | null; costo_unitario: number | null;
  consumo_en_unidad_compra: boolean; unidadInicial: string;
}
interface ColumnaEstado extends ColumnaVista { nueva?: boolean }

const input = "rounded-lg border border-ranch-marron/30 px-3 py-2 text-sm";
const boton = "rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema disabled:opacity-50";
const botonSec = "rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-xs font-semibold text-ranch-marron hover:bg-ranch-crema/60 disabled:opacity-40";
const th = "px-2 py-1 text-xs uppercase text-ranch-marron/60 align-bottom";

export default function DietasClient({
  puedeEditar, hoy, desde, categorias, categoriaId, filas, columnas: columnasIniciales, celdas, alimentos, avisos,
}: {
  puedeEditar: boolean;
  hoy: string;
  desde: string;
  categorias: { id: string; nombre: string }[];
  categoriaId: string;
  filas: FilaVista[];
  columnas: ColumnaVista[];
  celdas: Record<string, CeldaVista>;
  alimentos: AlimentoOpcion[];
  avisos: { externos: number; deCategoria: number };
}) {
  const router = useRouter();
  const inicial = useMemo(() => {
    const v: Record<string, string> = {};
    for (const [k, c] of Object.entries(celdas)) v[k] = c.texto;
    return v;
  }, [celdas]);

  const [valores, setValores] = useState<Record<string, string>>(inicial);
  const [columnas, setColumnas] = useState<ColumnaEstado[]>(columnasIniciales);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [aplicar, setAplicar] = useState<Record<string, string>>({});
  const [copiarDe, setCopiarDe] = useState("");
  const [nuevoAlimento, setNuevoAlimento] = useState("");
  const [vigente, setVigente] = useState(desde);
  const [busy, setBusy] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);

  // Tras guardar, la página trae los datos nuevos: se vuelve a partir de ellos.
  useEffect(() => { setValores(inicial); setColumnas(columnasIniciales); setSel(new Set()); }, [inicial, columnasIniciales]);
  useEffect(() => setVigente(desde), [desde]);

  const llave = (animal: string, alimento: string) => `${animal}|${alimento}`;
  const alimentoDe = (id: string) => alimentos.find((a) => a.id === id);

  // Interpreta una celda: null = vacía (o 0); "error" = texto que no es número.
  const leer = (texto: string | undefined): number | null | "error" => {
    const t = (texto ?? "").trim();
    if (!t) return null;
    const n = parseNumero(t);
    if (n === null || n < 0) return "error";
    return n > 0 ? n : null;
  };

  const cambiadas = useMemo(() => {
    const out: { animal_id: string; alimento_id: string; valor: string; unidad: string; consumo_libre: boolean; franjas: string[] }[] = [];
    let errores = 0;
    for (const f of filas) {
      for (const c of columnas) {
        const k = llave(f.id, c.alimento_id);
        const actual = leer(valores[k]);
        if (actual === "error") { errores++; continue; }
        const orig = celdas[k]?.valor && celdas[k].valor > 0 ? celdas[k].valor : null;
        const igual = actual === null ? orig === null : orig !== null && Math.abs(actual - orig) < 0.0005;
        if (!igual) out.push({ animal_id: f.id, alimento_id: c.alimento_id, valor: actual === null ? "" : String(actual), unidad: c.unidad, consumo_libre: c.consumoLibre, franjas: c.franjas });
      }
    }
    return { lista: out, errores };
  }, [valores, columnas, filas, celdas]); // eslint-disable-line react-hooks/exhaustive-deps

  // Turnos: solo las columnas cuyos turnos cambiaron frente a lo guardado (las nuevas se guardan con sus celdas).
  const turnosCambiados = columnas
    .filter((c) => !c.nueva)
    .filter((c) => c.franjas.join() !== (columnasIniciales.find((x) => x.alimento_id === c.alimento_id)?.franjas ?? []).join())
    .map((c) => ({ alimento_id: c.alimento_id, franjas: c.franjas }));
  const sucio = cambiadas.lista.length > 0 || turnosCambiados.length > 0;

  function irA(categoria: string, fecha: string) {
    if (sucio && !confirm("Hay cambios sin guardar que se perderán. ¿Continuar?")) { setVigente(desde); return; }
    router.push(`/admin/granja/dietas?categoria=${encodeURIComponent(categoria)}&desde=${encodeURIComponent(fecha)}`);
  }

  const setCelda = (animal: string, alimento: string, v: string) => setValores((p) => ({ ...p, [llave(animal, alimento)]: v }));

  const aplicarColumna = (alimentoId: string) => {
    const v = aplicar[alimentoId] ?? "";
    const destinos = sel.size > 0 ? filas.filter((f) => sel.has(f.id)) : filas;
    setValores((p) => {
      const n = { ...p };
      for (const f of destinos) n[llave(f.id, alimentoId)] = v;
      return n;
    });
  };

  const copiarDieta = () => {
    const origen = filas.find((f) => f.id === copiarDe);
    const destinos = filas.filter((f) => sel.has(f.id) && f.id !== copiarDe);
    if (!origen || destinos.length === 0) return;
    if (!confirm(`Copiar la dieta de ${origen.nombre} a ${destinos.length} animal(es)? Se reemplaza lo que tengan ahora en el cuadro (hasta que guarde).`)) return;
    setValores((p) => {
      const n = { ...p };
      for (const d of destinos) for (const c of columnas) n[llave(d.id, c.alimento_id)] = p[llave(origen.id, c.alimento_id)] ?? "";
      return n;
    });
  };

  const agregarColumna = () => {
    const a = alimentoDe(nuevoAlimento);
    if (!a || columnas.some((c) => c.alimento_id === a.id)) return;
    setColumnas((p) => [...p, { alimento_id: a.id, nombre: a.nombre, unidad: a.unidadInicial, consumoLibre: false, franjas: [], nueva: true }]);
    setNuevoAlimento("");
  };

  const cambiarColumna = (id: string, cambios: Partial<ColumnaEstado>) => setColumnas((p) => p.map((c) => (c.alimento_id === id ? { ...c, ...cambios } : c)));

  const alternarSel = (id: string) => setSel((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function guardar() {
    if (cambiadas.errores > 0) { setMensaje({ tipo: "error", texto: "Hay celdas con un valor que no es un número. Corríjalas." }); return; }
    if (!confirm(`Guardar ${cambiadas.lista.length} cambio(s) de cantidad con la dieta nueva desde ${vigente}${turnosCambiados.length ? ` y los turnos de ${turnosCambiados.length} columna(s), que rigen ya` : ""}? Las raciones viejas de esas celdas se cierran el día anterior.`)) return;
    setBusy(true);
    setMensaje(null);
    const r = await guardarDietas({ categoria_id: categoriaId, desde: vigente, celdas: cambiadas.lista, turnos: turnosCambiados });
    setBusy(false);
    if (!r.ok) { setMensaje({ tipo: "error", texto: r.error ?? "No se pudo guardar." }); return; }
    setMensaje({ tipo: "ok", texto: r.aviso ?? "Dietas guardadas." });
    router.refresh();
  }

  const libres = alimentos.filter((a) => !columnas.some((c) => c.alimento_id === a.id));

  return (
    <main className="mx-auto max-w-[110rem] p-3 sm:p-6">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ranch-marron">Cuadro de dietas</h1>
          <p className="text-xs text-ranch-marron/55">
            Cantidad diaria por cabeza. La dieta de una celda cambiada se cierra el día anterior a «vigente desde» y la nueva empieza ese día; nada se borra.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-ranch-marron/60">Categoría
            <select className={`${input} block`} value={categoriaId} onChange={(e) => irA(e.target.value, vigente)}>
              {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>
          <label className="text-xs text-ranch-marron/60">Vigente desde
            <input
              type="date" className={`${input} block`} min={hoy} value={vigente}
              onChange={(e) => { setVigente(e.target.value); if (e.target.value >= hoy) irA(categoriaId, e.target.value); }}
            />
          </label>
        </div>
      </div>

      {avisos.externos > 0 && <p className="mb-2 rounded-lg bg-ranch-crema px-3 py-2 text-xs text-ranch-marron/70">{avisos.externos} animal(es) en recintos externos no se alimentan desde la bodega y no salen aquí.</p>}
      {avisos.deCategoria > 0 && <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Hay {avisos.deCategoria} ración(es) definidas para toda la categoría; no se editan en este cuadro (están en Granja → Dieta).</p>}
      {!puedeEditar && <p className="mb-2 rounded-lg bg-ranch-crema px-3 py-2 text-xs text-ranch-marron/70">Solo lectura: tu rol puede ver las dietas pero no cambiarlas.</p>}

      {puedeEditar && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <select className={input} value={nuevoAlimento} onChange={(e) => setNuevoAlimento(e.target.value)} aria-label="Alimento nuevo">
            <option value="">Agregar alimento…</option>
            {libres.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
          <button className={botonSec} disabled={!nuevoAlimento} onClick={agregarColumna}>+ Agregar alimento</button>
          <span className="mx-1 hidden h-6 border-l border-ranch-marron/20 sm:block" />
          <select className={input} value={copiarDe} onChange={(e) => setCopiarDe(e.target.value)} aria-label="Copiar la dieta de">
            <option value="">Copiar la dieta de…</option>
            {filas.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
          </select>
          <button className={botonSec} disabled={!copiarDe || sel.size === 0} onClick={copiarDieta} title="Copia a los seleccionados">
            Copiar a los {sel.size} seleccionados
          </button>
          <span className="text-xs text-ranch-marron/50">{sel.size > 0 ? `${sel.size} seleccionado(s)` : "Sin selección: «Aplicar» afecta a todos"}</span>
        </div>
      )}

      <div className="max-h-[70vh] overflow-auto rounded-xl border border-ranch-marron/10 bg-white">
        <table className="min-w-max border-separate border-spacing-0 text-left text-xs uppercase leading-tight whitespace-nowrap">
          <thead>
            <tr>
              <th className={`${th} sticky left-0 top-0 z-30 min-w-[10rem] border-r border-ranch-marron/10 bg-ranch-crema`}>
                <label className="flex items-center gap-2">
                  {puedeEditar && (
                    <input
                      type="checkbox" aria-label="Seleccionar todos"
                      checked={filas.length > 0 && sel.size === filas.length}
                      onChange={(e) => setSel(e.target.checked ? new Set(filas.map((f) => f.id)) : new Set())}
                    />
                  )}
                  Animal / grupo
                </label>
              </th>
              {columnas.map((c) => {
                const a = alimentoDe(c.alimento_id);
                return (
                  <th key={c.alimento_id} className={`${th} sticky top-0 z-20 min-w-[7rem] bg-ranch-crema text-center`}>
                    <span className="leading-tight">{c.nombre}</span>
                    <span className="ml-1 text-[10px] font-normal normal-case text-ranch-marron/55">
                      {c.unidad} por cabeza/día{c.consumoLibre && !c.nueva ? " · consumo libre" : ""}
                    </span>
                    {c.nueva && (
                      <label className="mt-0.5 flex items-center justify-center gap-0.5 text-[10px] normal-case" title="Consumo libre: se anota una vez al día">
                        <input type="checkbox" checked={c.consumoLibre} onChange={(e) => cambiarColumna(c.alimento_id, { consumoLibre: e.target.checked })} />libre
                      </label>
                    )}
                    {puedeEditar ? (
                      <span className="mt-0.5 flex flex-nowrap items-center justify-center gap-1.5 normal-case" title="Turnos en que se da este alimento (vacío: los de la categoría). Aplica a toda la columna.">
                        {([["07:00", "7"], ["12:00", "12"], ["16:00", "4"]] as const).map(([f, e]) => (
                          <label key={f} className="flex items-center gap-0.5 text-[10px]">
                            <input type="checkbox" checked={c.franjas.includes(f)} onChange={(ev) => cambiarColumna(c.alimento_id, { franjas: ev.target.checked ? [...c.franjas, f].sort() : c.franjas.filter((x) => x !== f) })} />{e}
                          </label>
                        ))}
                      </span>
                    ) : (
                      <span className="ml-1 text-[10px] font-normal normal-case text-ranch-marron/55">{c.franjas.length ? `turnos: ${c.franjas.map((f) => ({ "07:00": "7", "12:00": "12", "16:00": "4" })[f]).join(", ")}` : "turnos de la categoría"}</span>
                    )}
                    {puedeEditar && (
                      <span className="mt-0.5 flex flex-nowrap items-center justify-center gap-1 normal-case">
                        <InputNumero
                          decimales={3}
                          className="h-6 w-14 rounded border border-ranch-marron/30 px-1 py-0 text-right text-xs"
                          placeholder="—" aria-label={`Valor para aplicar a ${c.nombre}`}
                          value={aplicar[c.alimento_id] ?? ""} onChange={(t) => setAplicar((p) => ({ ...p, [c.alimento_id]: t }))}
                        />
                        <button className="rounded border border-ranch-marron/30 px-1.5 py-0.5 text-[10px] font-semibold text-ranch-marron hover:bg-white" onClick={() => aplicarColumna(c.alimento_id)} title={sel.size > 0 ? "Aplicar a los seleccionados" : "Aplicar a todos"}>
                          Aplicar
                        </button>
                      </span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.id} className={sel.has(f.id) ? "bg-ranch-crema/50" : ""}>
                <td className={`sticky left-0 z-10 min-w-[10rem] border-r border-t border-ranch-marron/10 px-2 py-0.5 ${sel.has(f.id) ? "bg-ranch-crema" : "bg-white"}`}>
                  <label className="flex items-center gap-2">
                    {puedeEditar && <input type="checkbox" aria-label={`Seleccionar ${f.nombre}`} checked={sel.has(f.id)} onChange={() => alternarSel(f.id)} />}
                    <span className="font-semibold text-ranch-marron">{f.nombre}</span>
                    {f.sinDieta && <span className="ml-1 rounded bg-red-100 px-1 text-[10px] font-bold text-red-700" title="Este animal no tiene ninguna ración: asígnele su dieta">SIN DIETA</span>}
                    {f.dietaDesde && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800" title="Su dieta ya está programada y empieza ese día">DIETA DESDE {f.dietaDesde.slice(8, 10)}/{f.dietaDesde.slice(5, 7)}</span>}
                    {f.cabezas > 1 && <span className="text-[10px] text-ranch-marron/50">({f.cabezas})</span>}
                  </label>
                </td>
                {columnas.map((c) => {
                  const k = llave(f.id, c.alimento_id);
                  const v = valores[k] ?? "";
                  const orig = celdas[k];
                  const leido = leer(v);
                  const cambio = cambiadas.lista.some((x) => x.animal_id === f.id && x.alimento_id === c.alimento_id);
                  return (
                    <td key={c.alimento_id} className={`border-t border-ranch-marron/10 px-1.5 py-0.5 text-center ${v.trim() === "" && !puedeEditar ? "bg-gray-100" : ""}`}>
                      {puedeEditar ? (
                        <InputNumero
                          decimales={3}
                          className={`h-7 w-20 rounded-md border px-1.5 py-0 text-right text-base sm:text-sm ${leido === "error" ? "border-red-500 bg-red-50" : cambio ? "border-amber-400 bg-amber-50" : v.trim() === "" ? "border-ranch-marron/15 bg-gray-50" : "border-ranch-marron/30"}`}
                          value={v} aria-label={`${f.nombre} ${c.nombre}`}
                          title={orig?.grupal ? "Ración grupal: aquí se muestra por cabeza" : undefined}
                          onChange={(t) => setCelda(f.id, c.alimento_id, t)}
                        />
                      ) : (
                        <span className="text-ranch-marron">{v}</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            {filas.length === 0 && <tr><td className="px-3 py-4 text-sm text-ranch-marron/50" colSpan={columnas.length + 1}>No hay animales activos en esta categoría.</td></tr>}
          </tbody>
          <tfoot>
            <tr>
              <td className="sticky bottom-0 left-0 z-20 border-r border-t border-ranch-marron/10 bg-ranch-crema px-2 py-0.5 text-xs font-bold uppercase text-ranch-marron/70">
                Consumo diario
                <span className="ml-2 text-[10px] font-normal normal-case">en unidad de compra, por día</span>
              </td>
              {columnas.map((c) => {
                const a = alimentoDe(c.alimento_id);
                if (!a) return <td key={c.alimento_id} className="sticky bottom-0 border-t border-ranch-marron/10 bg-ranch-crema" />;
                const ahora = totalColumnaBase(filas.map((f) => ({ cabezas: f.cabezas, valor: valores[llave(f.id, c.alimento_id)] ?? "" })), c.unidad, a);
                const antes = totalColumnaBase(filas.map((f) => ({ cabezas: f.cabezas, valor: inicial[llave(f.id, c.alimento_id)] ?? "" })), c.unidad, a);
                return (
                  <td key={c.alimento_id} className="sticky bottom-0 z-10 border-t border-ranch-marron/10 bg-ranch-crema px-1.5 py-0.5 text-center text-xs font-semibold text-ranch-marron">
                    {ahora > 0 ? textoCompra(ahora, a) : "—"}
                    {ahora > 0 && <span className="ml-2 text-[10px] font-normal text-ranch-marron/50">{textoPeso(ahora, a)}</span>}
                    {ahora !== antes && <span className="ml-2 text-[10px] font-normal text-ranch-marron/55">antes: {antes > 0 ? textoCompra(antes, a) : "—"}</span>}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>

      {mensaje && (
        <p className={`mt-3 rounded-lg px-3 py-2 text-sm ${mensaje.tipo === "ok" ? "bg-green-50 text-ranch-verde" : "bg-red-50 text-red-700"}`}>{mensaje.texto}</p>
      )}

      {puedeEditar && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button className={boton} disabled={busy || !sucio} onClick={guardar}>
            {busy ? "Guardando…" : `Guardar ${cambiadas.lista.length + turnosCambiados.length} cambio(s)`}
          </button>
          <span className="text-xs text-ranch-marron/55">La dieta nueva rige desde <strong>{vigente}</strong>.</span>
          {sucio && <button className={botonSec} onClick={() => { setValores(inicial); setColumnas(columnasIniciales); }}>Descartar cambios</button>}
        </div>
      )}
    </main>
  );
}

