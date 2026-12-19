"use client";

// Alimentación FUERA DE LA DIETA (enfermedad, desnutrición, recuperación...) y listado de
// los suplementos que siguen vigentes. "Solo esta vez" registra una entrega suelta; "Varios
// días" crea un suplemento que sale en la planilla cada turno hasta la fecha fin.

import { useCallback, useEffect, useState } from "react";
import { cargarSuplementos, registrarFueraDeDieta, terminarSuplemento, type SuplementoVista } from "./actions";
import { MOTIVOS_EXTRA, PRIMER_DIA_REGISTRO } from "@/lib/animales/fuera-dieta";
import { unidadInicialColumna } from "@/lib/animales/dietas";
import { sumarDias } from "@/lib/animales/vigencia";
import InputNumero from "@/components/InputNumero";

const input = "rounded-lg border border-ranch-marron/30 px-3 py-2 text-sm";
const boton = "rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema disabled:opacity-50";
const botonSec = "rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-xs font-semibold text-ranch-marron hover:bg-ranch-crema/60";
const th = "px-3 py-1 text-xs uppercase text-ranch-marron/60";

interface AnimalOpcion { id: string; nombre: string; categoria: string; cantidad: number }
interface AlimentoOpcion { id: string; nombre: string; unidad_medida: string; equivalencia_g: number | null; costo_unitario: number | null; activo: boolean; consumo_en_unidad_compra: boolean }

const VACIO = { animal_id: "", alimento_id: "", cantidad: "", unidad: "g", motivo_extra: "", ordenado_por: "", nota: "", duracion: "una_vez" as "una_vez" | "varios_dias", hasta: "", fecha: "" };

export default function FueraDeDieta({
  hoy, fechaPlanilla, busy, correr, animales, alimentos, version, esSupervisor, onCambio,
}: {
  hoy: string;
  /** Fecha que tiene la planilla: es la que se propone para registrar. */
  fechaPlanilla?: string;
  busy: boolean;
  correr: (fn: () => Promise<{ ok: boolean; error?: string; aviso?: string }>, exito: string) => Promise<boolean>;
  animales: AnimalOpcion[];
  alimentos: AlimentoOpcion[];
  version: number;
  esSupervisor: boolean;
  /** Para que la planilla se recargue y muestre el suplemento nuevo. */
  onCambio: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [f, setF] = useState(VACIO);
  const [suplementos, setSuplementos] = useState<SuplementoVista[]>([]);

  const recargar = useCallback(async () => setSuplementos(await cargarSuplementos()), []);
  useEffect(() => { void recargar(); }, [recargar, version]);

  const activos = alimentos.filter((a) => a.activo);
  const alimento = activos.find((a) => a.id === f.alimento_id) ?? null;
  // La unidad no se elige: gramos (o paca para el heno), la de consumo.
  const unidadFija = alimento ? unidadInicialColumna(alimento) : "g";
  const grupos = [...new Set(animales.map((a) => a.categoria))].sort((a, b) => a.localeCompare(b, "es"));

  function elegirAlimento(id: string) {
    const a = activos.find((x) => x.id === id);
    setF({ ...f, alimento_id: id, unidad: a ? unidadInicialColumna(a) : "g" });
  }

  async function guardar() {
    const ok = await correr(
      () => registrarFueraDeDieta({
        animal_id: f.animal_id, alimento_id: f.alimento_id, cantidad: f.cantidad, unidad: unidadFija,
        motivo_extra: f.motivo_extra, ordenado_por: f.ordenado_por, nota: f.nota,
        duracion: f.duracion, hasta: f.duracion === "varios_dias" ? f.hasta : null, fecha: f.fecha || hoy,
      }),
      f.duracion === "una_vez" ? "Entrega registrada." : "Suplemento creado: saldrá en la planilla cada turno hasta la fecha fin.",
    );
    if (ok) {
      setF(VACIO);
      setAbierto(false);
      await recargar();
      onCambio();
    }
  }

  async function terminar(s: SuplementoVista) {
    if (!confirm(`¿Terminar hoy el suplemento de ${s.alimento} para ${s.destino}? Desde mañana ya no saldrá en la planilla.`)) return;
    const ok = await correr(() => terminarSuplemento(s.id), "Suplemento terminado.");
    if (ok) { await recargar(); onCambio(); }
  }

  return (
    <div className="mb-3">
      <button className={botonSec} onClick={() => { if (!abierto) setF((x) => ({ ...x, fecha: fechaPlanilla && fechaPlanilla <= hoy ? fechaPlanilla : hoy })); setAbierto(!abierto); }}>{abierto ? "Cerrar" : "+ Fuera de dieta"}</button>

      {abierto && (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50/50 p-3">
          <p className="mb-2 text-xs text-ranch-marron/60">
            Alimento que NO está en la dieta (animal enfermo, desnutrido, en recuperación...). Queda el motivo y quién lo ordenó.
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            <select className={input} value={f.animal_id} onChange={(e) => setF({ ...f, animal_id: e.target.value })}>
              <option value="">Animal o grupo…</option>
              {grupos.map((g) => (
                <optgroup key={g} label={g}>
                  {animales.filter((a) => a.categoria === g).map((a) => <option key={a.id} value={a.id}>{a.nombre}{a.cantidad > 1 ? ` (${a.cantidad})` : ""}</option>)}
                </optgroup>
              ))}
            </select>
            <select className={input} value={f.alimento_id} onChange={(e) => elegirAlimento(e.target.value)}>
              <option value="">Alimento…</option>
              {activos.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
            </select>
            <div className="flex gap-1">
              <InputNumero
                className={`${input} w-full`} decimales={2}
                placeholder={f.duracion === "una_vez" ? "Cantidad entregada" : "Cantidad por día"}
                value={f.cantidad} onChange={(t) => setF({ ...f, cantidad: t })}
              />
              <span className="flex items-center rounded-lg border border-ranch-marron/20 bg-white px-3 text-sm text-ranch-marron/70">{unidadFija}</span>
            </div>

            <select className={input} value={f.motivo_extra} onChange={(e) => setF({ ...f, motivo_extra: e.target.value })}>
              <option value="">Motivo (obligatorio)…</option>
              {MOTIVOS_EXTRA.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
            <input className={input} placeholder="Ordenado por (p. ej. la veterinaria)" value={f.ordenado_por} onChange={(e) => setF({ ...f, ordenado_por: e.target.value })} />
            <input className={input} placeholder="Nota" value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} />
          </div>

          <fieldset className="mt-3 flex flex-wrap items-center gap-4 text-sm text-ranch-marron">
            <legend className="mb-1 text-xs font-semibold text-ranch-marron/60">¿Cuándo y por cuánto tiempo?</legend>
            <label className="flex items-center gap-2 text-xs">
              {f.duracion === "una_vez" ? "Fecha" : "Desde"}
              <input type="date" className={input} min={PRIMER_DIA_REGISTRO} max={hoy} value={f.fecha || hoy} onChange={(e) => setF({ ...f, fecha: e.target.value })} />
            </label>
            <label className="flex items-center gap-1">
              <input type="radio" name="duracion" checked={f.duracion === "una_vez"} onChange={() => setF({ ...f, duracion: "una_vez" })} /> Solo esta vez
            </label>
            {esSupervisor && <label className="flex items-center gap-1">
              <input type="radio" name="duracion" checked={f.duracion === "varios_dias"} onChange={() => setF({ ...f, duracion: "varios_dias", hasta: f.hasta || sumarDias(hoy, 7) })} /> Varios días
            </label>}
            {f.duracion === "varios_dias" && (
              <label className="flex items-center gap-2 text-xs">
                hasta
                <input type="date" className={input} min={f.fecha || hoy} value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} />
              </label>
            )}
          </fieldset>
          <p className="mt-1 text-[11px] text-ranch-marron/50">
            {f.duracion === "una_vez"
              ? (f.fecha && f.fecha < hoy ? "Se registra con la fecha elegida (día anterior) y descuenta de bodega." : "Se registra ya la entrega y descuenta de bodega.")
              : `La cantidad es el TOTAL por día para ese animal o grupo; la planilla la reparte entre los turnos hasta la fecha fin, y luego deja de salir sola.${f.fecha && f.fecha < hoy ? " Los días ya pasados quedan registrados de una vez como entregados." : ""}`}
          </p>

          <button className={`${boton} mt-3`} disabled={busy} onClick={guardar}>
            {f.duracion === "una_vez" ? "Registrar entrega" : "Crear suplemento"}
          </button>
        </div>
      )}

      {suplementos.length > 0 && (
        <details className="mt-3 rounded-xl border border-amber-300 bg-white" open>
          <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-ranch-marron">Suplementos activos ({suplementos.length})</summary>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs uppercase leading-tight whitespace-nowrap">
              <thead className="bg-ranch-crema/60">
                <tr>
                  <th className={th}>Animal / grupo</th>
                  <th className={th}>Alimento</th>
                  <th className={`${th} text-right`}>Por día</th>
                  <th className={th}>Motivo</th>
                  <th className={th}>Ordenó</th>
                  <th className={th}>Hasta</th>
                  <th className={th}></th>
                </tr>
              </thead>
              <tbody>
                {suplementos.map((s) => (
                  <tr key={s.id} className="border-t border-ranch-marron/10" title={s.observaciones ?? undefined}>
                    <td className="px-3 py-0.5 font-semibold text-ranch-marron">{s.destino}</td>
                    <td className="px-3 py-0.5 text-ranch-marron/70">{s.alimento}</td>
                    <td className="px-3 py-0.5 text-right text-ranch-marron/70">{s.cantidadTexto}</td>
                    <td className="px-3 py-0.5 text-ranch-marron/70">{s.motivo}</td>
                    <td className="px-3 py-0.5 text-ranch-marron/70">{s.ordenado_por ?? "—"}</td>
                    <td className="px-3 py-0.5 text-ranch-marron/70">{s.hasta}</td>
                    <td className="px-3 py-0.5 text-right">{esSupervisor && <button className={botonSec} disabled={busy} onClick={() => terminar(s)}>Terminar hoy</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
