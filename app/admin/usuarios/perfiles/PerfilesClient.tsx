"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { catalogoOpciones } from "@/lib/menu";
import { NIVELES, nivelAlcanza, nivelMinimo, nivelEfectivo } from "@/lib/perfiles";
import { crearPerfil, guardarPerfil, cambiarEstadoPerfil } from "./actions";

interface Perfil { id: string; nombre: string; descripcion: string; nivel: string; opciones: string[]; activo: boolean; usuarios: string[] }
interface Borrador { id: string | null; nombre: string; descripcion: string; nivel: string; opciones: string[] }

const etiquetaNivel = (n: string) => NIVELES.find((x) => x.value === n)?.label ?? n;
const vacio: Borrador = { id: null, nombre: "", descripcion: "", nivel: "consulta", opciones: [] };
const dePerfil = (p: Perfil): Borrador => ({ id: p.id, nombre: p.nombre, descripcion: p.descripcion, nivel: p.nivel, opciones: [...p.opciones] });
const igual = (a: Borrador, b: Borrador) => a.nombre === b.nombre && a.descripcion === b.descripcion && a.nivel === b.nivel && [...a.opciones].sort().join("|") === [...b.opciones].sort().join("|");

export default function PerfilesClient({ perfiles, inicial }: { perfiles: Perfil[]; inicial: string | null }) {
  const router = useRouter();
  const catalogo = useMemo(() => catalogoOpciones(), []);
  const total = useMemo(() => catalogo.reduce((t, s) => t + s.grupos.reduce((u, g) => u + g.opciones.length, 0), 0), [catalogo]);
  const minimoDe = useMemo(() => new Map(catalogo.flatMap((s) => s.grupos.flatMap((g) => g.opciones.map((o) => [o.href, nivelMinimo([o.href])] as const)))), [catalogo]);

  const elegido = perfiles.find((p) => p.id === inicial) ?? perfiles[0];
  const [b, setB] = useState<Borrador>(elegido ? dePerfil(elegido) : vacio);
  const [original, setOriginal] = useState<Borrador>(elegido ? dePerfil(elegido) : vacio);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sucio = !igual(b, original);
  const marcadas = new Set(b.opciones);
  const actual = perfiles.find((p) => p.id === b.id);

  function abrir(nuevo: Borrador) {
    if (sucio && !confirm("Hay cambios sin guardar en este perfil. ¿Descartarlos?")) return;
    setB(nuevo);
    setOriginal(nuevo);
    setMsg(null);
  }

  // Al marcar, el nivel sube solo si no alcanza; al desmarcar no se toca (se puede bajar a mano).
  function poner(hrefs: string[], si: boolean) {
    const s = new Set(b.opciones);
    for (const h of hrefs) (si ? s.add(h) : s.delete(h));
    const opciones = [...s];
    setB({ ...b, opciones, nivel: si ? nivelEfectivo(b.nivel, opciones) : b.nivel });
  }

  async function guardar() {
    setBusy(true);
    const e = { nombre: b.nombre, descripcion: b.descripcion, nivel: b.nivel, opciones: b.opciones };
    const r = b.id ? await guardarPerfil(b.id, e) : await crearPerfil(e);
    setBusy(false);
    setMsg({ ok: r.ok, t: r.ok ? "Perfil guardado. Aplica de una vez a sus usuarios." : r.error ?? "Error" });
    if (r.ok) {
      const nb = { ...b, id: b.id ?? r.id ?? null, nombre: b.nombre.toUpperCase(), descripcion: b.descripcion.toUpperCase() };
      setB(nb);
      setOriginal(nb);
      if (!b.id && r.id) router.replace(`?id=${r.id}`);
      router.refresh();
    }
  }

  async function estado(activo: boolean) {
    if (!b.id) return;
    const r = await cambiarEstadoPerfil(b.id, activo);
    setMsg({ ok: r.ok, t: r.ok ? (activo ? "Perfil activado." : "Perfil desactivado.") : r.error ?? "Error" });
    if (r.ok) router.refresh();
  }

  const minimo = nivelMinimo(b.opciones);

  return (
    <main className="mx-auto max-w-7xl p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-black text-ranch-marron">Perfiles</h1>
        <Link href="/admin/usuarios" className="text-sm text-ranch-marron underline">Usuarios →</Link>
      </div>
      <p className="mb-4 text-sm text-ranch-marron/60">
        Marca con chulo las opciones del menú que tiene cada perfil. Lo que no esté marcado no sale en el menú y, si alguien entra por el enlace,
        la app no lo deja. Los cambios aplican de una vez a todos los usuarios del perfil.
      </p>

      <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
        {/* Lista de perfiles */}
        <aside className="space-y-2">
          <button onClick={() => abrir({ ...vacio })} className="w-full rounded-xl bg-ranch-marron px-3 py-2 text-sm font-semibold text-ranch-crema">+ Nuevo perfil</button>
          {perfiles.map((p) => (
            <button
              key={p.id}
              onClick={() => abrir(dePerfil(p))}
              className={`w-full rounded-xl border-2 px-3 py-2 text-left ${p.id === b.id ? "border-ranch-dorado bg-ranch-crema" : "border-ranch-marron/15 bg-white hover:bg-ranch-crema/50"} ${!p.activo ? "opacity-50" : ""}`}
            >
              <p className="font-bold text-ranch-marron">{p.nombre}{!p.activo && <span className="ml-1 text-xs font-normal">(inactivo)</span>}</p>
              <p className="text-xs text-ranch-marron/60">{etiquetaNivel(p.nivel)} · {p.opciones.length} opciones · {p.usuarios.length} usuario{p.usuarios.length === 1 ? "" : "s"}</p>
            </button>
          ))}
        </aside>

        {/* Editor */}
        <section className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4">
          {msg && <p className={`mb-3 rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>}

          <div className="grid gap-3 md:grid-cols-[1fr_1fr_16rem]">
            <label className="text-xs text-ranch-marron/60">Nombre del perfil
              <input value={b.nombre} onChange={(e) => setB({ ...b, nombre: e.target.value })} placeholder="Ej. CONTADOR" className="mt-1 w-full rounded-lg border border-ranch-marron/30 px-3 py-2 text-base text-ranch-marron" />
            </label>
            <label className="text-xs text-ranch-marron/60">Descripción
              <input value={b.descripcion} onChange={(e) => setB({ ...b, descripcion: e.target.value })} placeholder="Para qué es" className="mt-1 w-full rounded-lg border border-ranch-marron/30 px-3 py-2 text-base text-ranch-marron" />
            </label>
            <label className="text-xs text-ranch-marron/60">Nivel de autorización
              <select value={b.nivel} onChange={(e) => setB({ ...b, nivel: e.target.value })} className="mt-1 w-full rounded-lg border border-ranch-marron/30 px-3 py-2 text-base text-ranch-marron">
                {NIVELES.map((n) => <option key={n.value} value={n.value} disabled={!nivelAlcanza(n.value, b.opciones)}>{n.label}{!nivelAlcanza(n.value, b.opciones) ? " (no alcanza)" : ""}</option>)}
              </select>
            </label>
          </div>
          <p className="mt-1 text-xs text-ranch-marron/50">
            <b>{etiquetaNivel(b.nivel)}:</b> {NIVELES.find((n) => n.value === b.nivel)?.desc}. Con lo marcado, el nivel mínimo es <b>{etiquetaNivel(minimo)}</b>.
          </p>

          <div className="my-3 flex flex-wrap items-center gap-2 border-y border-ranch-marron/10 py-2 text-sm">
            <span className="font-bold text-ranch-marron">{b.opciones.length} de {total} opciones</span>
            <button onClick={() => poner(catalogo.flatMap((s) => s.grupos.flatMap((g) => g.opciones.map((o) => o.href))), true)} className="rounded border border-ranch-marron/20 px-2 py-0.5 text-xs hover:bg-ranch-crema">Marcar todo</button>
            <button onClick={() => setB({ ...b, opciones: [] })} className="rounded border border-ranch-marron/20 px-2 py-0.5 text-xs hover:bg-ranch-crema">Quitar todo</button>
            <span className="ml-auto flex gap-2">
              {b.id && <button onClick={() => abrir({ ...b, id: null, nombre: `${b.nombre} (COPIA)` })} className="rounded border border-ranch-marron/20 px-3 py-1 text-xs hover:bg-ranch-crema">Duplicar</button>}
              {actual && (actual.activo
                ? <button onClick={() => estado(false)} className="rounded border border-red-200 px-3 py-1 text-xs text-red-700 hover:bg-red-50">Desactivar</button>
                : <button onClick={() => estado(true)} className="rounded border border-ranch-verde/40 px-3 py-1 text-xs text-ranch-verde hover:bg-green-50">Activar</button>)}
              <button onClick={guardar} disabled={busy || !sucio || !b.nombre.trim()} className="rounded-lg bg-ranch-verde px-4 py-1 font-semibold text-white disabled:opacity-40">
                {busy ? "Guardando…" : b.id ? "Guardar cambios" : "Crear perfil"}
              </button>
            </span>
          </div>

          <div className="columns-1 gap-3 md:columns-2 2xl:columns-3">
            {catalogo.map((s) => {
              const hrefs = s.grupos.flatMap((g) => g.opciones.map((o) => o.href));
              const n = hrefs.filter((h) => marcadas.has(h)).length;
              return (
                <div key={s.id} className="mb-3 break-inside-avoid rounded-xl border border-ranch-marron/15">
                  <label className={`flex cursor-pointer items-center gap-2 rounded-t-xl px-3 py-2 ${n ? "bg-ranch-crema" : "bg-ranch-crema/40"}`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-ranch-verde"
                      checked={n === hrefs.length}
                      ref={(el) => { if (el) el.indeterminate = n > 0 && n < hrefs.length; }}
                      onChange={(e) => poner(hrefs, e.target.checked)}
                    />
                    <span className="font-bold text-ranch-marron">{s.icono} {s.label}</span>
                    <span className="ml-auto text-xs text-ranch-marron/50">{n}/{hrefs.length}</span>
                  </label>
                  <div className="px-3 pb-2">
                    {s.grupos.map((g, gi) => (
                      <div key={gi}>
                        {g.titulo && <p className="mt-2 text-[11px] font-bold uppercase text-ranch-marron/40">{g.titulo}</p>}
                        {g.opciones.map((o) => (
                          <label key={o.href} className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 hover:bg-ranch-crema/40" title={o.desc}>
                            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-ranch-verde" checked={marcadas.has(o.href)} onChange={(e) => poner([o.href], e.target.checked)} />
                            <span className="min-w-0 flex-1 text-sm leading-tight">
                              {o.icono} {o.label}
                              <span className="block truncate text-[11px] text-ranch-marron/45">{o.desc}</span>
                            </span>
                            {minimoDe.get(o.href) !== "granja" && minimoDe.get(o.href) !== "chofer" && minimoDe.get(o.href) !== "consulta" && (
                              <span className="shrink-0 rounded bg-ranch-marron/5 px-1 text-[10px] text-ranch-marron/50">{etiquetaNivel(minimoDe.get(o.href)!)}</span>
                            )}
                          </label>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {actual && (
            <p className="mt-2 text-xs text-ranch-marron/60">
              <b>Usuarios con este perfil:</b> {actual.usuarios.length ? actual.usuarios.join(", ") : "ninguno"} · se asignan en <Link href="/admin/usuarios" className="underline">Usuarios</Link>.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
