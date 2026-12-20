"use client";

import { useMemo, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import { formatearNumero, parseNumero } from "@/lib/dinero/numero";
import InputNumero from "@/components/InputNumero";
import {
  crearRecinto, editarRecinto, cambiarEstadoRecinto,
  crearAnimal, editarAnimal, trasladarAnimal, cambiarEstadoAnimal,
  crearAlimento, editarAlimento, cambiarEstadoAlimento, registrarMovimientoAlimento,
  crearRacion, editarRacion, cambiarEstadoRacion,
  anularAlimentacion,
  registrarCompraAlimento, anularCompraAlimento,
  registrarNovedadAnimal, anularNovedadAnimal, agregarFotosNovedad,
} from "./actions";
import FotosEvidencia from "@/components/FotosEvidencia";
import { NOVEDADES_ANIMAL, ETIQUETA_ANIMAL, EFECTO_ANIMAL, MOTIVO_OBLIGATORIO_ANIMAL, type TipoMovAnimal } from "@/lib/inventario/kardex";
import { subtotalSegunFactura } from "@/lib/animales/compras";
import CargarFactura from "@/components/CargarFactura";
import { guardarInsumo } from "@/app/admin/granja/actions";
import { CATEGORIAS_INSUMO, ETIQUETA_CATEGORIA, UNIDADES_INSUMO } from "@/lib/granja/insumos";

interface InsumoCompra { id: string; nombre: string; unidad: string }
import type { ResultadoLectura } from "@/lib/facturas/leer-bd";
import { precioConIva } from "@/lib/facturas/factura";
import PlanillaAlimentacion from "./PlanillaAlimentacion";
import { fechaAMD } from "@/lib/tiempo";
import { unidadConsumo } from "@/lib/animales/unidades";

/** Minúsculas y sin tildes, para que "pekin" encuentre "PEKÍN". */
const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ------------------------------------------------------------------ tipos

interface Traslado { fecha: string; origen: string | null; destino: string; cantidad: number; motivo: string | null }

export interface AnimalVista {
  id: string; nombre: string; codigo: string | null; categoria_id: string; categoria: string;
  recinto_id: string | null; recinto: string | null; ubicacion: string | null; cantidad: number;
  especie: string | null; raza: string | null; sexo: string; estado: string; observaciones: string | null;
  raciones: number; historial: Traslado[]; sinDietaBodega: boolean;
}

export interface RecintoVista {
  id: string; nombre: string; tipo: string | null; ubicacion: string | null; capacidad: number | null;
  descripcion: string | null; activo: boolean; ocupacion: number; grupos: number;
}

export interface AlimentoVista {
  id: string; nombre: string; tipo: string | null; unidad_medida: string; costo_unitario: number | null;
  equivalencia_g: number | null; existencia_base: number | null; existenciaTexto: string | null;
  valorExistencia: number | null; consumoDiarioTexto: string | null; costoDiario: number | null;
  autonomiaDias: number | null; convertible: boolean; activo: boolean;
  consumo_en_unidad_compra: boolean; existenciaPeso: string | null; consumoDiarioPeso: string | null;
}

export interface RacionVista {
  id: string; destino: string; esGrupo: boolean; destino_id: string; alimento_id: string; alimento: string;
  cantidad: number; unidad: string; modo: string; frecuencia: string; horario: string | null;
  observaciones: string | null; activo: boolean; cabezas: number; resumen: string;
  tipo: string; vigencia: string | null; cantidadConsumo: string; unidadConsumo: string;
  franjas: string[]; turnosTexto: string | null;
  diarioTexto: string | null; sugerido: { cantidad: string; unidad: string } | null;
  costoDiario: number | null; costoMensual: number | null;
}

export interface BitacoraVista {
  id: string; fecha: string; destino: string; recinto: string | null; alimento: string;
  entregadaTexto: string; planeadaTexto: string | null; cumple: boolean | null; costo: number | null;
  estado: string; motivo: string | null; observaciones: string | null; anulado: boolean; motivo_anulacion: string | null;
  automatico: boolean; franja: string | null;
}

export interface CompraVista {
  id: string; fecha: string; proveedor: string; numero_factura: string | null; observaciones: string | null;
  total: number; estado: string; motivo_anulacion: string | null; estadoGasto: string | null;
  lineas: { alimento: string; cantidadTexto: string; precio_unitario: number; unidad: string; subtotal: number }[];
}

export interface NovedadVista {
  id: string; fecha: string; grupo: string; categoria: string; tipo: string; etiqueta: string;
  cantidad: number; motivo: string | null; valor: number | null; tercero: string | null;
  anulado: boolean; motivo_anulacion: string | null; anulable: boolean;
  /** Fotos anexadas (muertes). */
  fotos: string[];
}

/** Máximo de fotos por novedad de muerte (igual que en el servidor). */
const MAX_FOTOS_NOVEDAD = 6;

/** Sube fotos a una novedad de muerte. */
function subirFotosNovedad(novedadId: string, fotos: File[]) {
  const fd = new FormData();
  fd.set("novedad_id", novedadId);
  fotos.forEach((f) => fd.append("fotos", f));
  return agregarFotosNovedad(fd);
}

export interface ResumenNovedadVista { tipo: string; etiqueta: string; movimientos: number; cantidad: number; valor: number }

interface Props {
  /** Animales con cabezas y sin ninguna ración de dieta vigente (alerta). */
  sinDieta: Array<{ id: string; nombre: string; categoria_id: string; categoria: string }>;
  /** Pestaña pedida por la URL (?tab=). */
  tabInicial?: string;
  esAdmin: boolean;
  esSupervisor: boolean;
  kpis: {
    cabezas: number; grupos: number; sinUbicacion: number; recintos: number;
    costoDiario: number; costoMensual: number; entregasHoy: number; costoHoy: number;
    racionesDiariasActivas: number;
  };
  animales: AnimalVista[];
  categorias: { id: string; nombre: string }[];
  recintos: RecintoVista[];
  alimentos: AlimentoVista[];
  raciones: RacionVista[];
  bitacora: BitacoraVista[];
  empleados: { id: string; nombre: string }[];
  compras: CompraVista[];
  proveedores: { id: string; nombre: string }[];
  insumos: InsumoCompra[];
  /** Fecha de hoy en Bogotá (YYYY-MM-DD), para el formulario de compra. */
  hoy: string;
  novedades: NovedadVista[];
  resumenMes: ResumenNovedadVista[];
}

type Pestana = "inventario" | "novedades" | "ubicacion" | "alimentos" | "compras" | "dieta" | "bitacora";

const PESTANAS: { id: Pestana; label: string }[] = [
  { id: "inventario", label: "Inventario" },
  { id: "novedades", label: "Novedades" },
  { id: "ubicacion", label: "Ubicación" },
  { id: "alimentos", label: "Alimentos" },
  { id: "compras", label: "Compras" },
  { id: "dieta", label: "Dieta" },
  { id: "bitacora", label: "Bitácora" },
];

const UNIDADES = ["g", "kg", "lb", "ml", "litro", "bulto", "unidad"];

/** Turnos de una ración: vacío = los de su categoría (equinos 7, 12 y 4; el resto 7 y 4). */
function SelectorTurnos({ valor, onChange }: { valor: string[]; onChange: (f: string[]) => void }) {
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs text-ranch-marron">
      <span className="font-semibold text-ranch-marron/60">Turnos:</span>
      {([["07:00", "7 a. m."], ["12:00", "12 m."], ["16:00", "4 p. m."]] as const).map(([f, etiqueta]) => (
        <label key={f} className="flex items-center gap-1">
          <input type="checkbox" checked={valor.includes(f)} onChange={(e) => onChange(e.target.checked ? [...valor, f].sort() : valor.filter((x) => x !== f))} />{etiqueta}
        </label>
      ))}
      <span className="text-[10px] text-ranch-marron/45">{valor.length === 0 ? "(vacío: los de la categoría)" : ""}</span>
    </span>
  );
}
/** La unidad en que se escribe una ración: gramos, o la de compra para lo que se consume así (heno). */
const unidadDeAlimento = (a: AlimentoVista | undefined) => (a ? unidadConsumo(a).unidad : "g");
const ESTADO_COLOR: Record<string, string> = {
  activo: "bg-ranch-verde/15 text-ranch-verde",
  enfermo: "bg-amber-100 text-amber-700",
  cuarentena: "bg-orange-100 text-orange-700",
  fallecido: "bg-red-100 text-red-700",
  trasladado: "bg-ranch-marron/10 text-ranch-marron/60",
};

const input = "rounded-lg border border-ranch-marron/30 px-3 py-2 text-sm";
const boton = "rounded-lg bg-ranch-marron px-4 py-2 text-sm font-semibold text-ranch-crema disabled:opacity-50";
const botonSec = "rounded-lg border border-ranch-marron/30 px-3 py-1.5 text-xs font-semibold text-ranch-marron hover:bg-ranch-crema/60";
const card = "rounded-2xl border-2 border-ranch-marron/15 bg-white";
const th = "px-3 py-1 text-xs uppercase text-ranch-marron/60";

// ------------------------------------------------------------------ filtro del inventario

interface FiltroInventario { buscar: string; categoria: string; recinto: string; verCero: boolean }
const FILTRO_VACIO: FiltroInventario = { buscar: "", categoria: "", recinto: "", verCero: false };

/** Filtro por cualquier campo: cada palabra debe aparecer en algún dato del grupo. */
function filtrarAnimales(animales: AnimalVista[], f: FiltroInventario): AnimalVista[] {
  const palabras = sinTildes(f.buscar).split(/\s+/).filter(Boolean);
  return animales.filter((a) => {
    if (!f.verCero && a.cantidad === 0) return false;
    if (f.categoria && a.categoria_id !== f.categoria) return false;
    if (f.recinto && (f.recinto === "-" ? a.recinto_id !== null : a.recinto_id !== f.recinto)) return false;
    if (palabras.length === 0) return true;
    const texto = sinTildes([
      a.nombre, a.codigo, a.categoria, a.recinto, a.ubicacion, a.especie, a.raza, a.sexo, a.estado, a.observaciones, String(a.cantidad),
    ].filter(Boolean).join(" "));
    return palabras.every((x) => texto.includes(x));
  });
}

const hayFiltro = (f: FiltroInventario) => f.buscar.trim() !== "" || !!f.categoria || !!f.recinto;

/**
 * Las tarjetas de arriba según el filtro del inventario. El costo de las raciones de un
 * grupo/animal entra completo; el de las raciones de toda una categoría entra en proporción
 * a las cabezas que se ven de esa categoría.
 */
function kpisFiltrados(animales: AnimalVista[], raciones: RacionVista[], visibles: AnimalVista[]) {
  const ids = new Set(visibles.map((a) => a.id));
  const cabezasCat = new Map<string, number>();
  const visiblesCat = new Map<string, number>();
  for (const a of animales) cabezasCat.set(a.categoria_id, (cabezasCat.get(a.categoria_id) ?? 0) + a.cantidad);
  for (const a of visibles) visiblesCat.set(a.categoria_id, (visiblesCat.get(a.categoria_id) ?? 0) + a.cantidad);
  let costoDiario = 0;
  let costoMensual = 0;
  for (const r of raciones) {
    if (!r.activo) continue;
    let peso = 0;
    if (r.esGrupo) peso = ids.has(r.destino_id) ? 1 : 0;
    else {
      const total = cabezasCat.get(r.destino_id) ?? 0;
      peso = total > 0 ? (visiblesCat.get(r.destino_id) ?? 0) / total : 0;
    }
    costoDiario += (r.costoDiario ?? 0) * peso;
    costoMensual += (r.costoMensual ?? 0) * peso;
  }
  return {
    cabezas: visibles.reduce((t, a) => t + a.cantidad, 0),
    grupos: visibles.length,
    recintos: new Set(visibles.map((a) => a.recinto_id).filter(Boolean)).size,
    sinUbicacion: visibles.filter((a) => !a.recinto_id).length,
    costoDiario: Math.round(costoDiario),
    costoMensual: Math.round(costoMensual),
  };
}

// ------------------------------------------------------------------ componente

export default function AnimalesClient(p: Props) {
  const router = useRouter();
  // La pestaña va en la URL (?tab=) para que el menú lateral abra cada una directo y la marque.
  const pestanaValida = (t?: string): Pestana => (PESTANAS.some((x) => x.id === t) ? (t as Pestana) : "inventario");
  const [tab, setTabEstado] = useState<Pestana>(pestanaValida(p.tabInicial));
  useEffect(() => setTabEstado(pestanaValida(p.tabInicial)), [p.tabInicial]); // eslint-disable-line react-hooks/exhaustive-deps
  const setTab = (t: Pestana) => {
    setTabEstado(t);
    window.history.replaceState(null, "", `?tab=${t}`);
  };
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [novedadPara, setNovedadPara] = useState("");
  // El filtro del inventario vive aquí para que las tarjetas de arriba lo sigan.
  const [filtro, setFiltro] = useState<FiltroInventario>(FILTRO_VACIO);
  const filtrando = hayFiltro(filtro);
  const tarjetas = useMemo(
    () => (filtrando ? kpisFiltrados(p.animales, p.raciones, filtrarAnimales(p.animales, filtro)) : p.kpis),
    [filtrando, filtro, p.animales, p.raciones, p.kpis],
  );

  async function correr(fn: () => Promise<{ ok: boolean; error?: string; aviso?: string }>, exito: string) {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    setMsg({ ok: r.ok, t: r.ok ? [exito, r.aviso].filter(Boolean).join(" ") : r.error ?? "Error" });
    if (r.ok) router.refresh();
    return r.ok;
  }

  const comun = { busy, correr, esAdmin: p.esAdmin, esSupervisor: p.esSupervisor };

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-4">
        <h1 className="text-2xl font-black text-ranch-marron">Animales</h1>
        <p className="text-sm text-ranch-marron/60">Inventario, ubicación, dieta y bitácora de alimentación</p>
      </div>

      {p.sinDieta.length > 0 && (
        <div className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800">
          <b>⚠ {p.sinDieta.length} animal{p.sinDieta.length === 1 ? "" : "es"} sin dieta:</b>{" "}
          {p.sinDieta.map((x, i) => (
            <span key={x.id}>
              {i > 0 && " · "}
              <a className="font-semibold uppercase underline" href={`/admin/granja/dietas?categoria=${x.categoria_id}`} title={`${x.categoria}: asignar dieta`}>{x.nombre}</a>
            </span>
          ))}
          <span className="ml-1 text-red-700/70">— asígnela en el Cuadro de dietas.</span>
        </div>
      )}

      {filtrando && (
        <p className="mb-1 text-xs font-semibold text-ranch-marron/60">
          Tarjetas filtradas por el inventario · <button className="underline" onClick={() => setFiltro(FILTRO_VACIO)}>ver todo</button>
        </p>
      )}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Cabezas" valor={formatearNumero(tarjetas.cabezas)} />
        <Kpi label="Grupos" valor={formatearMiles(tarjetas.grupos)} />
        <Kpi label="Recintos" valor={formatearMiles(tarjetas.recintos)} />
        <Kpi label="Sin ubicar" valor={formatearMiles(tarjetas.sinUbicacion)} alerta={tarjetas.sinUbicacion > 0} />
        <Kpi label="Alimento / día" valor={formatearCOP(tarjetas.costoDiario)} />
        <Kpi label="Alimento / mes" valor={formatearCOP(tarjetas.costoMensual)} />
      </div>

      <nav className="mb-4 flex flex-wrap gap-2">
        {PESTANAS.map((x) => (
          <button
            key={x.id}
            onClick={() => setTab(x.id)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === x.id ? "bg-ranch-marron text-ranch-crema" : "border border-ranch-marron/25 text-ranch-marron hover:bg-ranch-crema/60"}`}
          >
            {x.label}
          </button>
        ))}
      </nav>

      {msg && (
        <p className={`mb-4 rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{msg.t}</p>
      )}

      {tab === "inventario" && (
        <Inventario
          {...comun} animales={p.animales} categorias={p.categorias} recintos={p.recintos} filtro={filtro} setFiltro={setFiltro}
          irANovedad={(id) => { setNovedadPara(id); setMsg(null); setTab("novedades"); }}
        />
      )}
      {tab === "novedades" && (
        <Novedades {...comun} animales={p.animales} novedades={p.novedades} resumenMes={p.resumenMes} hoy={p.hoy} inicial={novedadPara} />
      )}
      {tab === "ubicacion" && <Ubicacion {...comun} recintos={p.recintos} animales={p.animales} />}
      {tab === "alimentos" && <Alimentos {...comun} alimentos={p.alimentos} />}
      {tab === "compras" && <Compras {...comun} compras={p.compras} proveedores={p.proveedores} alimentos={p.alimentos} insumos={p.insumos} hoy={p.hoy} />}
      {tab === "dieta" && <Dieta {...comun} raciones={p.raciones} animales={p.animales} categorias={p.categorias} alimentos={p.alimentos} />}
      {tab === "bitacora" && (
        <Bitacora {...comun} hoy={p.hoy} bitacora={p.bitacora} raciones={p.raciones} animales={p.animales} alimentos={p.alimentos} empleados={p.empleados} kpis={p.kpis} />
      )}
    </main>
  );
}

interface Comun {
  busy: boolean;
  esAdmin: boolean;
  /** Los maestros (recintos, alimentos, dieta) son de supervisor; granja solo opera. */
  esSupervisor: boolean;
  correr: (fn: () => Promise<{ ok: boolean; error?: string; aviso?: string }>, exito: string) => Promise<boolean>;
}

// ------------------------------------------------------------------ INVENTARIO

function Inventario({ busy, correr, animales, categorias, recintos, irANovedad, filtro, setFiltro }: Comun & {
  animales: AnimalVista[]; categorias: { id: string; nombre: string }[]; recintos: RecintoVista[]; irANovedad: (id: string) => void;
  filtro: FiltroInventario; setFiltro: (f: FiltroInventario) => void;
}) {
  const vacio = { nombre: "", categoria_id: "", recinto_id: "", cantidad: "1", origen: "saldo_inicial", especie: "", observaciones: "" };
  const [nuevo, setNuevo] = useState(vacio);
  const [abierto, setAbierto] = useState(false);
  const [traslado, setTraslado] = useState<{ id: string; recinto_id: string; motivo: string; cantidad: string } | null>(null);
  const [edicion, setEdicion] = useState<{ id: string; nombre: string; estado: string; sinDietaBodega: boolean } | null>(null);
  const [historial, setHistorial] = useState<string | null>(null);
  const { buscar, categoria, recinto, verCero } = filtro;
  const setBuscar = (v: string) => setFiltro({ ...filtro, buscar: v });
  const setCategoria = (v: string) => setFiltro({ ...filtro, categoria: v });
  const setRecinto = (v: string) => setFiltro({ ...filtro, recinto: v });
  const setVerCero = (v: boolean) => setFiltro({ ...filtro, verCero: v });
  const activos = recintos.filter((r) => r.activo);

  const visibles = filtrarAnimales(animales, filtro);
  const enCero = animales.filter((a) => a.cantidad === 0).length;
  const cabezasVisibles = visibles.reduce((t, a) => t + a.cantidad, 0);
  const filtrando = hayFiltro(filtro);

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-bold text-ranch-marron">
          Inventario ({filtrando ? `${visibles.length} de ${animales.length}` : visibles.length} grupos · {formatearMiles(cabezasVisibles)} cabezas)
        </h2>
        <div className="flex flex-wrap gap-2">
          <a
            className={botonSec} title="Descarga en Excel lo que se ve con el filtro actual"
            href={`/admin/animales/xlsx?${new URLSearchParams({ buscar, categoria, recinto, ...(verCero ? { verCero: "1" } : {}) }).toString()}`}
          >⬇ Excel</a>
          <a className={botonSec} href="/admin/reportes/inventarios?r=animales" target="_blank" rel="noreferrer" title="Abre el inventario de animales listo para Guardar como PDF">🖨 PDF</a>
          <button onClick={() => setAbierto(!abierto)} className={botonSec}>{abierto ? "Cerrar" : "+ Nuevo animal o grupo"}</button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          className={`${input} min-w-52 flex-1`}
          placeholder="Buscar en cualquier campo: nombre, especie, raza, categoría, recinto, estado…"
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
        />
        <select className={input} value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          <option value="">Todas las categorías</option>
          {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <select className={input} value={recinto} onChange={(e) => setRecinto(e.target.value)}>
          <option value="">Todos los recintos</option>
          <option value="-">Sin ubicar</option>
          {recintos.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
        </select>
        {enCero > 0 && (
          <label className="flex items-center gap-1 text-xs text-ranch-marron/70">
            <input type="checkbox" checked={verCero} onChange={(e) => setVerCero(e.target.checked)} /> Ver grupos en 0 ({enCero})
          </label>
        )}
        {filtrando && (
          <button className={botonSec} onClick={() => setFiltro({ ...FILTRO_VACIO, verCero })}>Limpiar</button>
        )}
      </div>

      {abierto && (
        <section className={`mb-4 ${card} p-4`}>
          <div className="grid gap-3 sm:grid-cols-3">
            <input className={input} placeholder="Nombre del grupo (p. ej. Gallinas ponedoras)" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
            <select className={input} value={nuevo.categoria_id} onChange={(e) => setNuevo({ ...nuevo, categoria_id: e.target.value })}>
              <option value="">Categoría…</option>
              {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
            <InputNumero decimales={0} className={input} placeholder="Cabezas" value={nuevo.cantidad} onChange={(t) => setNuevo({ ...nuevo, cantidad: t })} />
            <select className={input} value={nuevo.origen} onChange={(e) => setNuevo({ ...nuevo, origen: e.target.value })} title="De dónde salen esas cabezas">
              <option value="saldo_inicial">Ya estaban en el parque (censo)</option>
              <option value="compra">Compra</option>
              <option value="nacimiento">Nacimiento</option>
              <option value="donacion_recibida">Donación recibida</option>
            </select>
            <select className={input} value={nuevo.recinto_id} onChange={(e) => setNuevo({ ...nuevo, recinto_id: e.target.value })}>
              <option value="">Sin ubicación…</option>
              {activos.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
            </select>
            <input className={input} placeholder="Especie (opcional)" value={nuevo.especie} onChange={(e) => setNuevo({ ...nuevo, especie: e.target.value })} />
            <input className={input} placeholder="Observación (opcional)" value={nuevo.observaciones} onChange={(e) => setNuevo({ ...nuevo, observaciones: e.target.value })} />
          </div>
          <button
            className={`${boton} mt-3`}
            disabled={busy}
            onClick={async () => {
              const ok = await correr(() => crearAnimal(nuevo), "Grupo creado.");
              if (ok) setNuevo(vacio);
            }}
          >
            Crear grupo
          </button>
        </section>
      )}

      <div className={`overflow-x-auto ${card}`}>
        <table className="w-full text-left text-xs uppercase leading-tight whitespace-nowrap">
          <thead className="bg-ranch-crema/60">
            <tr>
              <th className={th}>Grupo</th>
              <th className={`${th} text-right`}>Cabezas</th>
              <th className={th}>Categoría</th>
              <th className={th}>Ubicación</th>
              <th className={`${th} text-center`}>Raciones</th>
              <th className={th}>Estado</th>
              <th className={th}></th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((a) => (
              <FilaAnimal
                key={a.id} a={a} busy={busy} correr={correr} recintos={activos} irANovedad={irANovedad}
                traslado={traslado} setTraslado={setTraslado}
                edicion={edicion} setEdicion={setEdicion}
                historial={historial} setHistorial={setHistorial}
              />
            ))}
            {visibles.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-ranch-marron/50 normal-case">{animales.length === 0 ? "Aún no hay animales cargados." : "Ningún grupo coincide con el filtro."}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

const botonIcono = "flex h-7 w-7 items-center justify-center rounded-md border border-ranch-marron/25 text-sm leading-none hover:bg-ranch-crema/60 disabled:opacity-50";

function FilaAnimal({
  a, busy, correr, recintos, traslado, setTraslado, edicion, setEdicion, historial, setHistorial, irANovedad,
}: {
  a: AnimalVista; busy: boolean; recintos: RecintoVista[];
  correr: Comun["correr"];
  irANovedad: (id: string) => void;
  traslado: { id: string; recinto_id: string; motivo: string; cantidad: string } | null;
  setTraslado: (v: { id: string; recinto_id: string; motivo: string; cantidad: string } | null) => void;
  edicion: { id: string; nombre: string; estado: string; sinDietaBodega: boolean } | null;
  setEdicion: (v: { id: string; nombre: string; estado: string; sinDietaBodega: boolean } | null) => void;
  historial: string | null;
  setHistorial: (v: string | null) => void;
}) {
  const editando = edicion?.id === a.id;
  const trasladando = traslado?.id === a.id;

  return (
    <>
      <tr className="border-t border-ranch-marron/10 align-middle">
        <td className="whitespace-nowrap px-3 py-0.5 font-semibold text-ranch-marron">
          {editando ? (
            <input className={`${input} w-40`} value={edicion.nombre} onChange={(e) => setEdicion({ ...edicion, nombre: e.target.value })} />
          ) : (
            <>
              {a.nombre}
              {a.especie && <span className="ml-2 text-xs font-normal text-ranch-marron/50">{a.especie}</span>}
            </>
          )}
        </td>
        <td className="px-3 py-0.5 text-right font-bold text-ranch-marron">
          {formatearNumero(a.cantidad)}
        </td>
        <td className="whitespace-nowrap px-3 py-0.5 text-ranch-marron/70">{a.categoria}</td>
        <td className="whitespace-nowrap px-3 py-0.5 text-ranch-marron/70">
          {a.recinto ? (
            <>
              {a.recinto}
              {a.ubicacion && <span className="ml-2 text-xs text-ranch-marron/45">{a.ubicacion}</span>}
            </>
          ) : (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">sin ubicar</span>
          )}
        </td>
        <td className="px-3 py-0.5 text-center text-ranch-marron/70" title={a.sinDietaBodega ? "No come de la bodega" : undefined}>{a.raciones || (a.sinDietaBodega ? "NO APLICA" : "—")}</td>
        <td className="px-3 py-0.5">
          {editando ? (
            <>
            <select className={input} value={edicion.estado} onChange={(e) => setEdicion({ ...edicion, estado: e.target.value })}>
              {["activo", "enfermo", "cuarentena", "fallecido", "trasladado"].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <label className="ml-2 inline-flex items-center gap-1 text-[10px] normal-case text-ranch-marron/70" title="Se alimenta por otro lado: no sale en la alerta de animales sin dieta">
              <input type="checkbox" checked={edicion.sinDietaBodega} onChange={(e) => setEdicion({ ...edicion, sinDietaBodega: e.target.checked })} /> no come de la bodega
            </label>
            </>
          ) : (
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase ${ESTADO_COLOR[a.estado] ?? ""}`}>{a.estado}</span>
          )}
        </td>
        <td className="px-3 py-0.5">
          <div className="flex flex-nowrap justify-end gap-1">
            {editando ? (
              <>
                <button
                  className={botonSec} disabled={busy}
                  onClick={async () => {
                    const ok = await correr(() => editarAnimal(a.id, { nombre: edicion.nombre, estado: edicion.estado, sin_dieta_bodega: edicion.sinDietaBodega }), "Grupo actualizado.");
                    if (ok) setEdicion(null);
                  }}
                >Guardar</button>
                <button className={botonSec} onClick={() => setEdicion(null)}>Cancelar</button>
              </>
            ) : (
              <div className="flex flex-nowrap gap-1">
                <button className={botonIcono} title="Novedad (parto, muerte, venta…)" aria-label="Novedad" onClick={() => irANovedad(a.id)}>📝</button>
                <button className={botonIcono} title="Trasladar a otro recinto" aria-label="Trasladar" onClick={() => setTraslado(trasladando ? null : { id: a.id, recinto_id: "", motivo: "", cantidad: formatearNumero(a.cantidad) })}>🚚</button>
                <button className={botonIcono} title="Editar nombre y estado" aria-label="Editar" onClick={() => setEdicion({ id: a.id, nombre: a.nombre, estado: a.estado, sinDietaBodega: a.sinDietaBodega })}>✏️</button>
                <button className={`${botonIcono} ${historial === a.id ? "bg-ranch-crema" : ""}`} title={historial === a.id ? "Ocultar historial" : "Ver historial de ubicación"} aria-label="Historial" onClick={() => setHistorial(historial === a.id ? null : a.id)}>🕘</button>
                <button
                  className={`${botonIcono} border-red-300 hover:bg-red-50`} disabled={busy} title="Quitar de la lista" aria-label="Quitar de la lista"
                  onClick={() => {
                    if (confirm(`¿Quitar "${a.nombre}" de la lista? No cambia el censo: para muertes, ventas o entregas usa una Novedad.`)) {
                      correr(() => cambiarEstadoAnimal(a.id, false), "Grupo quitado de la lista.");
                    }
                  }}
                >🗑️</button>
              </div>
            )}
          </div>
        </td>
      </tr>

      {trasladando && (
        <tr className="border-t border-ranch-marron/5 bg-ranch-crema/30">
          <td colSpan={7} className="px-3 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-ranch-marron">Trasladar</span>
              <InputNumero decimales={0} className={`${input} w-20 text-right`} value={traslado.cantidad} onChange={(t) => setTraslado({ ...traslado, cantidad: t })} title="Cabezas que se mueven" />
              <span className="text-sm font-semibold text-ranch-marron">de {a.cantidad} de {a.nombre} a:</span>
              <select className={input} value={traslado.recinto_id} onChange={(e) => setTraslado({ ...traslado, recinto_id: e.target.value })}>
                <option value="">Recinto destino…</option>
                {recintos.filter((r) => r.id !== a.recinto_id).map((r) => <option key={r.id} value={r.id}>{r.nombre}{r.capacidad ? ` (${r.ocupacion}/${r.capacidad})` : ""}</option>)}
              </select>
              <input className={`${input} flex-1`} placeholder="Motivo (opcional)" value={traslado.motivo} onChange={(e) => setTraslado({ ...traslado, motivo: e.target.value })} />
              <button
                className={boton} disabled={busy}
                onClick={async () => {
                  const ok = await correr(() => trasladarAnimal(a.id, traslado.recinto_id, { motivo: traslado.motivo, cantidad: traslado.cantidad }), "Traslado registrado.");
                  if (ok) setTraslado(null);
                }}
              >Trasladar</button>
            </div>
            {(parseNumero(traslado.cantidad) ?? 0) > 0 && (parseNumero(traslado.cantidad) ?? 0) < a.cantidad && (
              <p className="mt-2 text-xs text-ranch-marron/60">Traslado parcial: esas cabezas pasan a un grupo &quot;{a.nombre}&quot; en el recinto destino (si no existe, se crea). El censo total no cambia.</p>
            )}
            {recintos.length === 0 && <p className="mt-2 text-xs text-amber-700">No hay recintos creados. Créalos en la pestaña Ubicación.</p>}
          </td>
        </tr>
      )}

      {historial === a.id && (
        <tr className="border-t border-ranch-marron/5 bg-ranch-crema/20">
          <td colSpan={7} className="px-3 py-3">
            <p className="mb-2 text-xs font-bold uppercase text-ranch-marron/60">Historial de ubicación</p>
            {a.historial.length === 0 ? (
              <p className="text-sm text-ranch-marron/50">Sin movimientos registrados.</p>
            ) : (
              <ul className="space-y-1 text-sm text-ranch-marron/75">
                {a.historial.map((h, i) => (
                  <li key={i}>
                    <span className="text-ranch-marron/50">{fechaAMD(h.fecha)}</span> · {h.origen ?? "sin ubicación"} → <strong>{h.destino}</strong> ({h.cantidad} cabezas)
                    {h.motivo && <span className="text-ranch-marron/50"> · {h.motivo}</span>}
                  </li>
                ))}
              </ul>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

// ------------------------------------------------------------------ NOVEDADES (kardex del censo)

const PIDE_VALOR: TipoMovAnimal[] = ["compra", "venta"];
const PIDE_TERCERO: TipoMovAnimal[] = ["compra", "venta", "donacion_recibida", "entrega"];
const AYUDA_MOTIVO: Partial<Record<TipoMovAnimal, string>> = {
  muerte: "Causa de la muerte (obligatoria)",
  sacrificio: "Motivo del sacrificio (obligatorio)",
  perdida: "Qué pasó: robo, fuga, extravío (obligatorio)",
  entrega: "A quién y por qué (obligatorio)",
  ajuste: "Por qué no cuadraba el conteo (obligatorio)",
  nacimiento: "Madre, sexo de las crías (opcional)",
};

function Novedades({
  busy, correr, esAdmin, animales, novedades, resumenMes, hoy, inicial,
}: Comun & { animales: AnimalVista[]; novedades: NovedadVista[]; resumenMes: ResumenNovedadVista[]; hoy: string; inicial: string }) {
  const vacio = { animal_id: inicial, tipo: "", cantidad: "1", fecha: hoy, motivo: "", valor: "", tercero: "" };
  const [f, setF] = useState(vacio);
  const [filtro, setFiltro] = useState("");
  const [anulando, setAnulando] = useState<{ id: string; motivo: string } | null>(null);
  const [fotos, setFotos] = useState<File[]>([]);
  const [claveFotos, setClaveFotos] = useState(0); // reinicia el selector de fotos
  const [fotosPara, setFotosPara] = useState<{ id: string; fotos: File[] } | null>(null);
  const tipo = f.tipo as TipoMovAnimal;
  const grupo = animales.find((a) => a.id === f.animal_id);
  const efecto = f.tipo ? EFECTO_ANIMAL[tipo] : null;
  const n = f.cantidad.trim() ? parseCOP(f.cantidad) : NaN;
  const quedan = grupo && Number.isInteger(n)
    ? efecto === "ajuste" ? n : efecto === "entrada" ? grupo.cantidad + n : efecto === "salida" ? grupo.cantidad - n : null
    : null;

  const visibles = filtro ? novedades.filter((x) => x.tipo === filtro) : novedades;
  const tiposEnLista = Array.from(new Set(novedades.map((x) => x.tipo)));

  return (
    <>
      <section className={`mb-4 ${card} p-4`}>
        <h2 className="mb-1 font-bold text-ranch-marron">Registrar novedad</h2>
        <p className="mb-3 text-xs text-ranch-marron/60">
          Todo lo que cambia el número de animales entra por aquí: las cabezas del grupo se recalculan solas.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <select className={input} value={f.animal_id} onChange={(e) => setF({ ...f, animal_id: e.target.value })}>
            <option value="">Grupo…</option>
            {animales.map((a) => <option key={a.id} value={a.id}>{a.nombre} · {formatearNumero(a.cantidad)}{a.recinto ? ` · ${a.recinto}` : ""}</option>)}
          </select>
          <select className={input} value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
            <option value="">Tipo de novedad…</option>
            <optgroup label="Entran (+)">
              {NOVEDADES_ANIMAL.filter((t) => EFECTO_ANIMAL[t] === "entrada").map((t) => <option key={t} value={t}>{ETIQUETA_ANIMAL[t]}</option>)}
            </optgroup>
            <optgroup label="Salen (−)">
              {NOVEDADES_ANIMAL.filter((t) => EFECTO_ANIMAL[t] === "salida").map((t) => <option key={t} value={t}>{ETIQUETA_ANIMAL[t]}</option>)}
            </optgroup>
            <optgroup label="Conteo">
              <option value="ajuste">{ETIQUETA_ANIMAL.ajuste}</option>
            </optgroup>
          </select>
          <input className={input} type="date" max={hoy} value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} title="Fecha en que ocurrió" />
          <label className="flex items-center gap-2 text-sm text-ranch-marron/70">
            {tipo === "ajuste" ? "Cabezas contadas" : "Cabezas"}
            <InputNumero decimales={0} className={`${input} w-24 text-right`} value={f.cantidad} onChange={(t) => setF({ ...f, cantidad: t })} />
          </label>
          {PIDE_VALOR.includes(tipo) && (
            <InputNumero decimales={0} className={input} placeholder={tipo === "compra" ? "Valor total de la compra ($)" : "Valor total de la venta ($)"} value={f.valor} onChange={(t) => setF({ ...f, valor: t })} />
          )}
          {PIDE_TERCERO.includes(tipo) && (
            <input className={input} placeholder={tipo === "venta" || tipo === "entrega" ? "Quién lo recibe" : "Quién lo vende o entrega"} value={f.tercero} onChange={(e) => setF({ ...f, tercero: e.target.value })} />
          )}
          <input
            className={`${input} sm:col-span-3`}
            placeholder={AYUDA_MOTIVO[tipo] ?? "Observación (opcional)"}
            value={f.motivo}
            onChange={(e) => setF({ ...f, motivo: e.target.value })}
          />
          {tipo === "muerte" && (
            <div className="sm:col-span-3">
              <FotosEvidencia key={claveFotos} max={MAX_FOTOS_NOVEDAD} onCambio={setFotos} etiqueta="Fotos del animal (opcional, hasta 6)" />
            </div>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            className={boton} disabled={busy}
            onClick={async () => {
              const conFotos = tipo === "muerte" ? fotos : [];
              const ok = await correr(async () => {
                const r = await registrarNovedadAnimal({ ...f, valor: f.valor || null });
                if (!r.ok || !r.id || !conFotos.length) return r;
                const rf = await subirFotosNovedad(r.id, conFotos);
                return { ok: true, aviso: rf.ok ? [r.aviso, rf.aviso].filter(Boolean).join(" ") : `${r.aviso ?? ""} Pero las fotos no se guardaron: ${rf.error} Anéxalas desde el kardex.` };
              }, "Novedad registrada.");
              if (ok) { setF({ ...vacio, animal_id: f.animal_id }); setFotos([]); setClaveFotos((k) => k + 1); }
            }}
          >Registrar</button>
          {grupo && quedan !== null && (
            <span className={`text-sm ${quedan < 0 ? "font-semibold text-red-600" : "text-ranch-marron/70"}`}>
              {grupo.nombre}: {formatearNumero(grupo.cantidad)} → <strong>{formatearNumero(quedan)}</strong> cabezas
            </span>
          )}
          {MOTIVO_OBLIGATORIO_ANIMAL.includes(tipo) && !f.motivo.trim() && (
            <span className="text-xs text-amber-700">Falta el motivo.</span>
          )}
        </div>
      </section>

      <h2 className="mb-2 font-bold text-ranch-marron">Este mes</h2>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {resumenMes.length === 0 && <p className="col-span-full text-sm text-ranch-marron/50">Sin novedades este mes.</p>}
        {resumenMes.map((r) => (
          <div key={r.tipo} className={`${card} p-3`}>
            <p className="text-xs uppercase text-ranch-marron/50">{r.etiqueta}</p>
            <p className="text-xl font-black text-ranch-marron">{formatearMiles(r.cantidad)}</p>
            <p className="text-xs text-ranch-marron/60">{formatearMiles(r.movimientos)} registro(s){r.valor > 0 ? ` · ${formatearCOP(r.valor)}` : ""}</p>
          </div>
        ))}
      </div>

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-ranch-marron">Kardex del censo</h2>
        <select className={input} value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="">Todas las novedades</option>
          {tiposEnLista.map((t) => <option key={t} value={t}>{ETIQUETA_ANIMAL[t as TipoMovAnimal] ?? t}</option>)}
        </select>
      </div>
      <div className={`overflow-x-auto ${card}`}>
        <table className="w-full text-left text-xs uppercase leading-tight whitespace-nowrap">
          <thead className="bg-ranch-crema/60">
            <tr>
              <th className={th}>Fecha</th>
              <th className={th}>Grupo</th>
              <th className={th}>Novedad</th>
              <th className={`${th} text-right`}>Cabezas</th>
              <th className={th}>Detalle</th>
              <th className={th}></th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((x) => {
              const ef = EFECTO_ANIMAL[x.tipo as TipoMovAnimal];
              const signo = ef === "entrada" ? "+" : ef === "salida" ? "−" : "=";
              return (
                <tr key={x.id} className={`border-t border-ranch-marron/10 align-top ${x.anulado ? "opacity-50" : ""}`}>
                  <td className="whitespace-nowrap px-3 py-0.5 text-ranch-marron/70">{fechaAMD(x.fecha)}</td>
                  <td className="px-3 py-0.5 font-semibold text-ranch-marron">
                    {x.grupo}<span className="ml-2 text-xs font-normal text-ranch-marron/50">{x.categoria}</span>
                  </td>
                  <td className="px-3 py-0.5 text-ranch-marron/80">
                    {x.etiqueta}
                    {x.anulado && <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">anulada</span>}
                  </td>
                  <td className={`px-3 py-0.5 text-right font-bold ${ef === "salida" ? "text-red-600" : ef === "entrada" ? "text-ranch-verde" : "text-ranch-marron"}`}>
                    {signo}{formatearMiles(x.cantidad)}
                  </td>
                  <td className="px-3 py-0.5 text-xs text-ranch-marron/70">
                    {[x.motivo, x.tercero, x.valor ? formatearCOP(x.valor) : null].filter(Boolean).join(" · ") || "—"}
                    {x.anulado && x.motivo_anulacion && <span className="ml-2 text-red-700">Anulada: {x.motivo_anulacion}</span>}
                    {x.fotos.length > 0 && (
                      <span className="mt-1 flex flex-wrap gap-1">
                        {x.fotos.map((fid, i) => (
                          <a key={fid} href={`/admin/granja/fotos/${fid}`} target="_blank" rel="noreferrer">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/admin/granja/fotos/${fid}`} alt={`Foto ${i + 1}`} className="h-12 w-12 rounded object-cover" />
                          </a>
                        ))}
                      </span>
                    )}
                    {x.tipo === "muerte" && !x.anulado && x.fotos.length < MAX_FOTOS_NOVEDAD && (
                      fotosPara?.id === x.id ? (
                        <div className="mt-2 flex flex-wrap items-end gap-2">
                          <FotosEvidencia max={MAX_FOTOS_NOVEDAD - x.fotos.length} onCambio={(fs) => setFotosPara({ id: x.id, fotos: fs })} etiqueta="Anexar fotos" />
                          <button
                            className={botonSec} disabled={busy || !fotosPara.fotos.length}
                            onClick={async () => { if (await correr(() => subirFotosNovedad(x.id, fotosPara.fotos), "Fotos anexadas.")) setFotosPara(null); }}
                          >Guardar fotos</button>
                          <button className={botonSec} onClick={() => setFotosPara(null)}>Cancelar</button>
                        </div>
                      ) : (
                        <button className="mt-1 block text-xs text-ranch-marron underline" onClick={() => setFotosPara({ id: x.id, fotos: [] })}>📷 {x.fotos.length ? "Más fotos" : "Anexar fotos"}</button>
                      )
                    )}
                  </td>
                  <td className="px-3 py-0.5 text-right">
                    {esAdmin && x.anulable && (
                      anulando?.id === x.id ? (
                        <div className="flex flex-nowrap justify-end gap-1">
                          <input className={`${input} w-40`} placeholder="Motivo" value={anulando.motivo} onChange={(e) => setAnulando({ ...anulando, motivo: e.target.value })} />
                          <button
                            className={botonSec} disabled={busy}
                            onClick={async () => { if (await correr(() => anularNovedadAnimal(x.id, anulando.motivo), "Novedad anulada; el censo se recalculó.")) setAnulando(null); }}
                          >Confirmar</button>
                          <button className={botonSec} onClick={() => setAnulando(null)}>No</button>
                        </div>
                      ) : (
                        <button className={botonSec} onClick={() => setAnulando({ id: x.id, motivo: "" })}>Anular</button>
                      )
                    )}
                  </td>
                </tr>
              );
            })}
            {visibles.length === 0 && (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-ranch-marron/50 normal-case">Sin novedades registradas.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ UBICACIÓN

function Ubicacion({ busy, correr, esSupervisor, recintos, animales }: Comun & { recintos: RecintoVista[]; animales: AnimalVista[] }) {
  const [nuevo, setNuevo] = useState({ nombre: "", tipo: "", ubicacion: "", capacidad: "", descripcion: "" });
  const [edicion, setEdicion] = useState<{ id: string; nombre: string; tipo: string; ubicacion: string; capacidad: string; descripcion: string } | null>(null);
  const sinUbicar = animales.filter((a) => !a.recinto_id);

  return (
    <>
      {esSupervisor && (
      <section className={`mb-4 ${card} p-4`}>
        <h2 className="mb-3 font-bold text-ranch-marron">Nuevo recinto</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <input className={input} placeholder="Nombre (p. ej. Corral de las cabras)" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
          <input className={input} placeholder="Tipo (corral, establo, aviario, estanque…)" value={nuevo.tipo} onChange={(e) => setNuevo({ ...nuevo, tipo: e.target.value })} />
          <input className={input} placeholder="Zona del parque (granja, lago…)" value={nuevo.ubicacion} onChange={(e) => setNuevo({ ...nuevo, ubicacion: e.target.value })} />
          <InputNumero decimales={0} className={input} placeholder="Capacidad en cabezas (opcional)" value={nuevo.capacidad} onChange={(t) => setNuevo({ ...nuevo, capacidad: t })} />
          <input className={`${input} sm:col-span-2`} placeholder="Descripción (opcional)" value={nuevo.descripcion} onChange={(e) => setNuevo({ ...nuevo, descripcion: e.target.value })} />
        </div>
        <button
          className={`${boton} mt-3`} disabled={busy}
          onClick={async () => {
            const ok = await correr(() => crearRecinto(nuevo), "Recinto creado.");
            if (ok) setNuevo({ nombre: "", tipo: "", ubicacion: "", capacidad: "", descripcion: "" });
          }}
        >Crear recinto</button>
      </section>
      )}

      {sinUbicar.length > 0 && (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {sinUbicar.length} grupo(s) sin ubicación: {sinUbicar.slice(0, 6).map((a) => a.nombre).join(", ")}
          {sinUbicar.length > 6 ? "…" : ""}. Asígnalos con el botón <strong>Trasladar</strong> del inventario.
        </p>
      )}

      <div className={`overflow-x-auto ${card}`}>
        <table className="w-full text-left text-xs uppercase leading-tight whitespace-nowrap">
          <thead className="bg-ranch-crema/60">
            <tr>
              <th className={th}>Recinto</th>
              <th className={th}>Tipo</th>
              <th className={th}>Zona</th>
              <th className={`${th} text-right`}>Ocupación</th>
              <th className={`${th} text-center`}>Grupos</th>
              <th className={th}></th>
            </tr>
          </thead>
          <tbody>
            {recintos.map((r) => {
              const editando = edicion?.id === r.id;
              const lleno = r.capacidad !== null && r.ocupacion > r.capacidad;
              return (
                <tr key={r.id} className={`border-t border-ranch-marron/10 ${r.activo ? "" : "opacity-50"}`}>
                  <td className="px-3 py-0.5 font-semibold text-ranch-marron">
                    {editando ? <input className={`${input} w-44`} value={edicion.nombre} onChange={(e) => setEdicion({ ...edicion, nombre: e.target.value })} /> : r.nombre}
                  </td>
                  <td className="px-3 py-0.5 text-ranch-marron/70">
                    {editando ? <input className={`${input} w-32`} value={edicion.tipo} onChange={(e) => setEdicion({ ...edicion, tipo: e.target.value })} /> : r.tipo ?? "—"}
                  </td>
                  <td className="px-3 py-0.5 text-ranch-marron/70">
                    {editando ? <input className={`${input} w-32`} value={edicion.ubicacion} onChange={(e) => setEdicion({ ...edicion, ubicacion: e.target.value })} /> : r.ubicacion ?? "—"}
                  </td>
                  <td className={`px-3 py-0.5 text-right font-semibold ${lleno ? "text-red-600" : "text-ranch-marron"}`}>
                    {editando ? (
                      <InputNumero decimales={0} className={`${input} w-24 text-right`} value={edicion.capacidad} onChange={(t) => setEdicion({ ...edicion, capacidad: t })} />
                    ) : (
                      <>{formatearNumero(r.ocupacion)}{r.capacidad !== null && <span className="font-normal text-ranch-marron/50"> / {formatearNumero(r.capacidad)}</span>}</>
                    )}
                  </td>
                  <td className="px-3 py-0.5 text-center text-ranch-marron/70">{r.grupos || "—"}</td>
                  <td className="px-3 py-0.5">
                    <div className="flex flex-nowrap justify-end gap-1">
                      {editando ? (
                        <>
                          <button
                            className={botonSec} disabled={busy}
                            onClick={async () => {
                              const ok = await correr(() => editarRecinto(r.id, edicion), "Recinto actualizado.");
                              if (ok) setEdicion(null);
                            }}
                          >Guardar</button>
                          <button className={botonSec} onClick={() => setEdicion(null)}>Cancelar</button>
                        </>
                      ) : (
                        esSupervisor && (
                        <>
                          <button className={botonSec} onClick={() => setEdicion({ id: r.id, nombre: r.nombre, tipo: r.tipo ?? "", ubicacion: r.ubicacion ?? "", capacidad: r.capacidad === null ? "" : formatearNumero(r.capacidad), descripcion: r.descripcion ?? "" })}>Editar</button>
                          <button className={botonSec} disabled={busy} onClick={() => correr(() => cambiarEstadoRecinto(r.id, !r.activo), r.activo ? "Recinto desactivado." : "Recinto activado.")}>
                            {r.activo ? "Desactivar" : "Activar"}
                          </button>
                        </>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {recintos.length === 0 && (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-ranch-marron/50 normal-case">Todavía no hay recintos. Crea el primero arriba.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ ALIMENTOS

function Alimentos({ busy, correr, esSupervisor, alimentos }: Comun & { alimentos: AlimentoVista[] }) {
  const [nuevo, setNuevo] = useState({ nombre: "", tipo: "", unidad_medida: "bulto", costo_unitario: "", equivalencia_g: "", consumo_en_unidad_compra: false });
  const [creando, setCreando] = useState(false);
  const [edicion, setEdicion] = useState<{ id: string; nombre: string; tipo: string; unidad_medida: string; costo_unitario: string; equivalencia_g: string; consumo_en_unidad_compra: boolean } | null>(null);
  const [mov, setMov] = useState<{ id: string; tipo: string; cantidad: string; unidad: string; motivo: string; costo: string } | null>(null);
  const sinEquivalencia = alimentos.filter((a) => a.activo && !a.convertible);

  return (
    <>
      {esSupervisor && !creando && (
        <button className={`${boton} mb-4`} onClick={() => setCreando(true)}>+ Nuevo alimento</button>
      )}
      {esSupervisor && creando && (
      <section className={`mb-4 ${card} p-4`}>
        <h2 className="mb-1 font-bold text-ranch-marron">Nuevo alimento</h2>
        <p className="mb-3 text-xs text-ranch-marron/55">
          La <strong>equivalencia</strong> son los gramos (o ml) que trae una unidad de compra: un bulto de 40 kg = 40000.
          Sin ella no se puede calcular consumo ni costo de raciones en kg o gramos.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <input className={input} placeholder="Nombre (p. ej. Prepico Dorado)" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
          <input className={input} placeholder="Tipo (concentrado, forraje…)" value={nuevo.tipo} onChange={(e) => setNuevo({ ...nuevo, tipo: e.target.value })} />
          <input className={input} placeholder="Unidad de compra (bulto, kg…)" value={nuevo.unidad_medida} onChange={(e) => setNuevo({ ...nuevo, unidad_medida: e.target.value })} />
          <InputNumero decimales={0} className={input} placeholder="Costo por unidad (COP)" value={nuevo.costo_unitario} onChange={(t) => setNuevo({ ...nuevo, costo_unitario: t })} />
          <InputNumero decimales={0} className={input} placeholder="Equivalencia en gramos (40000)" value={nuevo.equivalencia_g} onChange={(t) => setNuevo({ ...nuevo, equivalencia_g: t })} />
          <label className="flex items-center gap-2 text-sm text-ranch-marron sm:col-span-3">
            <input type="checkbox" checked={nuevo.consumo_en_unidad_compra} onChange={(e) => setNuevo({ ...nuevo, consumo_en_unidad_compra: e.target.checked })} />
            Se consume en la unidad de compra (p. ej. heno por paca){nuevo.consumo_en_unidad_compra && !nuevo.equivalencia_g.trim() ? " — falta la equivalencia" : ""}
          </label>
        </div>
        <div className="mt-3 flex gap-2">
          <button
            className={boton} disabled={busy}
            onClick={async () => {
              const ok = await correr(() => crearAlimento(nuevo), "Alimento creado.");
              if (ok) {
                setNuevo({ nombre: "", tipo: "", unidad_medida: "bulto", costo_unitario: "", equivalencia_g: "", consumo_en_unidad_compra: false });
                setCreando(false);
              }
            }}
          >Crear alimento</button>
          <button className={botonSec} onClick={() => setCreando(false)}>Cancelar</button>
        </div>
      </section>
      )}

      {sinEquivalencia.length > 0 && (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Sin equivalencia declarada: {sinEquivalencia.map((a) => a.nombre).join(", ")}. Sus raciones no calculan consumo ni costo.
        </p>
      )}

      <div className={`overflow-x-auto ${card}`}>
        <table className="w-full text-left text-xs uppercase leading-tight whitespace-nowrap">
          <thead className="bg-ranch-crema/60">
            <tr>
              <th className={th}>Alimento</th>
              <th className={th}>Unidad</th>
              <th className={th}>Se consume en</th>
              <th className={`${th} text-right`}>Costo</th>
              <th className={`${th} text-right`}>Existencia</th>
              <th className={`${th} text-right`}>Valor</th>
              <th className={`${th} text-right`}>Consumo/día</th>
              <th className={`${th} text-right`}>$/día</th>
              <th className={`${th} text-right`}>Autonomía (días)</th>
              <th className={th}></th>
            </tr>
          </thead>
          <tbody>
            {alimentos.map((a) => {
              const editando = edicion?.id === a.id;
              const moviendo = mov?.id === a.id;
              return (
                <FilaAlimento
                  key={a.id} a={a} busy={busy} correr={correr} esSupervisor={esSupervisor}
                  editando={editando} edicion={edicion} setEdicion={setEdicion}
                  moviendo={moviendo} mov={mov} setMov={setMov}
                />
              );
            })}
            {alimentos.length === 0 && (
              <tr><td colSpan={10} className="px-3 py-6 text-center text-ranch-marron/50 normal-case">No hay alimentos cargados.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function FilaAlimento({
  a, busy, correr, esSupervisor, editando, edicion, setEdicion, moviendo, mov, setMov,
}: {
  a: AlimentoVista; busy: boolean; correr: Comun["correr"]; esSupervisor: boolean;
  editando: boolean;
  edicion: { id: string; nombre: string; tipo: string; unidad_medida: string; costo_unitario: string; equivalencia_g: string; consumo_en_unidad_compra: boolean } | null;
  setEdicion: (v: { id: string; nombre: string; tipo: string; unidad_medida: string; costo_unitario: string; equivalencia_g: string; consumo_en_unidad_compra: boolean } | null) => void;
  moviendo: boolean;
  mov: { id: string; tipo: string; cantidad: string; unidad: string; motivo: string; costo: string } | null;
  setMov: (v: { id: string; tipo: string; cantidad: string; unidad: string; motivo: string; costo: string } | null) => void;
}) {
  return (
    <>
      <tr className={`border-t border-ranch-marron/10 align-middle uppercase ${a.activo ? "" : "opacity-50"}`}>
        <td className="whitespace-nowrap px-3 py-0.5 font-semibold text-ranch-marron">
          {editando && edicion ? <input className={`${input} w-40`} value={edicion.nombre} onChange={(e) => setEdicion({ ...edicion, nombre: e.target.value })} /> : (
            <>{a.nombre}{a.tipo && <span className="ml-2 text-xs font-normal text-ranch-marron/50">{a.tipo}</span>}</>
          )}
        </td>
        <td className="whitespace-nowrap px-3 py-0.5 text-ranch-marron/70">
          {editando && edicion ? <input className={`${input} w-24`} value={edicion.unidad_medida} onChange={(e) => setEdicion({ ...edicion, unidad_medida: e.target.value })} /> : (
            <>{a.unidad_medida}{a.equivalencia_g && <span className="ml-1 text-xs text-ranch-marron/45">{formatearNumero(a.equivalencia_g / 1000, { max: 3 })} kg</span>}</>
          )}
        </td>
        <td className="whitespace-nowrap px-3 py-0.5 text-xs text-ranch-marron/60">
          {editando && edicion ? (
            <label className="flex items-center gap-1 normal-case">
              <input type="checkbox" checked={edicion.consumo_en_unidad_compra} onChange={(e) => setEdicion({ ...edicion, consumo_en_unidad_compra: e.target.checked })} />
              unidad de compra
            </label>
          ) : (a.consumo_en_unidad_compra ? a.unidad_medida : "gramos")}
        </td>
        <td className="whitespace-nowrap px-3 py-0.5 text-right text-ranch-marron/70">
          {editando && edicion ? <InputNumero decimales={0} className={`${input} w-28 text-right`} value={edicion.costo_unitario} onChange={(t) => setEdicion({ ...edicion, costo_unitario: t })} /> : (a.costo_unitario !== null ? formatearCOP(a.costo_unitario) : "—")}
        </td>
        <td className="whitespace-nowrap px-3 py-0.5 text-right text-ranch-marron">
          {editando && edicion ? (
            <label className="flex items-center justify-end gap-1 text-[11px] font-semibold uppercase text-ranch-marron/60" title="Gramos que trae una unidad de compra (bulto de 25 kg = 25.000). Ojo: cambiarlo no corrige la existencia ya contada; después haz un ajuste por conteo.">
              <InputNumero decimales={0} className={`${input} w-28 text-right`} placeholder="g por unidad" value={edicion.equivalencia_g} onChange={(t) => setEdicion({ ...edicion, equivalencia_g: t })} />
              g por {edicion.unidad_medida.toLowerCase() || "unidad"}
            </label>
          ) : (
            <span title={a.existenciaPeso ?? undefined}>{a.existenciaTexto ?? "—"}</span>
          )}
        </td>
        <td className="whitespace-nowrap px-3 py-0.5 text-right text-ranch-marron/60">{a.valorExistencia !== null ? formatearCOP(a.valorExistencia) : "—"}</td>
        <td className="whitespace-nowrap px-3 py-0.5 text-right text-ranch-marron/70">
          <span title={a.consumoDiarioPeso ?? undefined}>{a.consumoDiarioTexto ?? "—"}</span>
        </td>
        <td className="whitespace-nowrap px-3 py-0.5 text-right text-ranch-marron/60">{a.costoDiario !== null ? formatearCOP(a.costoDiario) : "—"}</td>
        <td className={`px-3 py-0.5 text-right font-semibold ${a.autonomiaDias !== null && a.autonomiaDias < 7 ? "text-red-600" : "text-ranch-marron/70"}`}>
          {a.autonomiaDias !== null ? formatearNumero(a.autonomiaDias) : "—"}
        </td>
        <td className="px-3 py-0.5">
          <div className="flex flex-nowrap justify-end gap-1">
            {editando && edicion ? (
              <>
                <button className={botonSec} disabled={busy} onClick={async () => { if (await correr(() => editarAlimento(a.id, edicion), "Alimento actualizado.")) setEdicion(null); }}>Guardar</button>
                <button className={botonSec} onClick={() => setEdicion(null)}>Cancelar</button>
              </>
            ) : (
              <>
                {esSupervisor && <button className={botonIcono} title="Editar alimento" aria-label="Editar" onClick={() => setEdicion({ id: a.id, nombre: a.nombre, tipo: a.tipo ?? "", unidad_medida: a.unidad_medida, costo_unitario: a.costo_unitario === null ? "" : formatearMiles(a.costo_unitario), equivalencia_g: a.equivalencia_g === null ? "" : formatearNumero(a.equivalencia_g), consumo_en_unidad_compra: a.consumo_en_unidad_compra })}>✏️</button>}
                <button className={`${botonIcono} ${moviendo ? "bg-ranch-crema" : ""}`} title="Movimiento: entrada, salida o conteo físico" aria-label="Movimiento" onClick={() => setMov(moviendo ? null : { id: a.id, tipo: "entrada", cantidad: "", unidad: a.unidad_medida, motivo: "", costo: "" })}>📦</button>
                {esSupervisor && <button className={`${botonIcono} ${a.activo ? "border-red-300 hover:bg-red-50" : ""}`} disabled={busy} title={a.activo ? "Desactivar alimento" : "Activar alimento"} aria-label={a.activo ? "Desactivar" : "Activar"} onClick={() => correr(() => cambiarEstadoAlimento(a.id, !a.activo), a.activo ? "Alimento desactivado." : "Alimento activado.")}>{a.activo ? "⛔" : "✅"}</button>}
              </>
            )}
          </div>
        </td>
      </tr>

      {moviendo && mov && (
        <tr className="border-t border-ranch-marron/5 bg-ranch-crema/30">
          <td colSpan={10} className="px-3 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <select className={input} value={mov.tipo} onChange={(e) => setMov({ ...mov, tipo: e.target.value })}>
                <option value="entrada">Entrada (compra)</option>
                <option value="salida">Salida (merma)</option>
                <option value="ajuste">Ajuste por conteo físico</option>
              </select>
              <InputNumero decimales={3} className={`${input} w-28`} placeholder="Cantidad" value={mov.cantidad} onChange={(t) => setMov({ ...mov, cantidad: t })} />
              <select className={input} value={mov.unidad} onChange={(e) => setMov({ ...mov, unidad: e.target.value })}>
                {Array.from(new Set([a.unidad_medida, ...UNIDADES])).map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
              <InputNumero decimales={0} className={`${input} w-32`} placeholder="Costo COP" value={mov.costo} onChange={(t) => setMov({ ...mov, costo: t })} />
              <input className={`${input} flex-1`} placeholder="Motivo" value={mov.motivo} onChange={(e) => setMov({ ...mov, motivo: e.target.value })} />
              <button
                className={boton} disabled={busy}
                onClick={async () => {
                  const ok = await correr(() => registrarMovimientoAlimento({ alimento_id: a.id, tipo: mov.tipo, cantidad: mov.cantidad, unidad: mov.unidad, motivo: mov.motivo, costo: mov.costo }), "Movimiento registrado.");
                  if (ok) setMov(null);
                }}
              >Registrar</button>
            </div>
            <p className="mt-2 text-xs text-ranch-marron/50">
              El <strong>ajuste</strong> fija el saldo al valor contado; la existencia siempre se recalcula desde estos movimientos.
            </p>
          </td>
        </tr>
      )}
    </>
  );
}

// ------------------------------------------------------------------ COMPRAS

/** "2,5" → 2.5 ; "1.500" → 1500 (igual que el servidor, `parseNumero`). NaN si no es número. */
function numeroEscrito(texto: string): number {
  return parseNumero(texto) ?? NaN;
}

const pesos = (texto: string): number => (texto.trim() ? parseCOP(texto) : NaN);

/** Línea de la compra. `fact`: viene de una factura cargada (su descripción, cantidad y valor exacto con IVA). */
type TipoLinea = "alimento" | "insumo" | "otro";
interface LineaForm {
  tipo: TipoLinea;
  alimento_id: string; insumo_id: string; cantidad: string; precio: string;
  fact?: { descripcion: string; cantidad: number; unidad: string | null; total: number; por: "aprendido" | "parecido" | null };
}
const lineaVacia = (): LineaForm => ({ tipo: "alimento", alimento_id: "", insumo_id: "", cantidad: "", precio: "" });
/** 12.5 → "12,5" (como lo escribe la persona). */
const cantidadTexto = (n: number) => formatearNumero(n, { max: 3 });
const ETIQUETA_TIPO: Record<TipoLinea, string> = { alimento: "Alimento", insumo: "Medicamento o insumo", otro: "Otro gasto" };

/** Ficha corta para crear, desde la línea de la factura, el alimento o el insumo que no existe. */
type Creando =
  | { i: number; tipo: "alimento"; nombre: string; unidad: string; kg: string }
  | { i: number; tipo: "insumo"; nombre: string; unidad: string; categoria: string };

function Compras({
  busy, correr, esAdmin, esSupervisor, compras, proveedores, alimentos, insumos, hoy,
}: Comun & { compras: CompraVista[]; proveedores: { id: string; nombre: string }[]; alimentos: AlimentoVista[]; insumos: InsumoCompra[]; hoy: string }) {
  const router = useRouter();
  // Lo que se crea desde la factura se suma a las listas de una vez (antes de que llegue el refresco).
  const [nuevosAlimentos, setNuevosAlimentos] = useState<{ id: string; nombre: string; unidad_medida: string }[]>([]);
  const [nuevosInsumos, setNuevosInsumos] = useState<InsumoCompra[]>([]);
  const activos = [...alimentos.filter((a) => a.activo), ...nuevosAlimentos.filter((n) => !alimentos.some((a) => a.id === n.id)).map((n) => ({ ...n, costo_unitario: null }) as unknown as AlimentoVista)];
  const listaInsumos = [...insumos, ...nuevosInsumos.filter((n) => !insumos.some((x) => x.id === n.id))];
  const [proveedorId, setProveedorId] = useState("");
  const [proveedorNuevo, setProveedorNuevo] = useState("");
  const [fecha, setFecha] = useState(hoy);
  const [factura, setFactura] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [lineas, setLineas] = useState<LineaForm[]>([lineaVacia()]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [anulando, setAnulando] = useState<{ id: string; motivo: string } | null>(null);
  const [cargada, setCargada] = useState<{ archivoId: string; nit: string | null; vence: string | null; total: number } | null>(null);
  const [cargaKey, setCargaKey] = useState(0);
  const [creando, setCreando] = useState<Creando | null>(null);
  const [errorCrear, setErrorCrear] = useState<string | null>(null);

  const alimentoDe = (id: string) => activos.find((a) => a.id === id);
  const insumoDe = (id: string) => listaInsumos.find((x) => x.id === id);
  const subtotal = (l: LineaForm) => {
    if (l.tipo !== "alimento") return 0;
    const c = numeroEscrito(l.cantidad);
    const p = pesos(l.precio);
    return Number.isFinite(c) && Number.isFinite(p) ? subtotalSegunFactura({ cantidad: c, precio_unitario: p, subtotal_factura: l.fact?.total }) : 0;
  };
  const total = lineas.reduce((t, l) => t + subtotal(l), 0);
  const totalInsumos = lineas.filter((l) => l.tipo === "insumo" && l.fact).reduce((t, l) => t + l.fact!.total, 0);
  const totalOtros = lineas.filter((l) => l.tipo === "otro" && l.fact).reduce((t, l) => t + l.fact!.total, 0);

  const cambiarLinea = (i: number, cambio: Partial<LineaForm>) =>
    setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...cambio } : l)));

  // En una línea de factura, cambiar la cantidad (p. ej. la factura en kg y el alimento en bultos)
  // reparte el mismo valor de la línea: el precio se recalcula.
  function cambiarCantidad(i: number, texto: string) {
    const l = lineas[i];
    const c = numeroEscrito(texto);
    cambiarLinea(i, l.fact && Number.isFinite(c) && c > 0 ? { cantidad: texto, precio: formatearMiles(precioConIva(l.fact.total, c)) } : { cantidad: texto });
  }

  function aplicarFactura(r: ResultadoLectura) {
    const f = r.factura;
    if (r.proveedor) { setProveedorId(r.proveedor.id); setProveedorNuevo(""); }
    else { setProveedorId("nuevo"); setProveedorNuevo(f.proveedor.nombre); }
    if (f.fecha) setFecha(f.fecha > hoy ? hoy : f.fecha);
    setFactura(f.numero ?? "");
    setCargada({ archivoId: r.archivoId, nit: f.proveedor.nit, vence: f.vence, total: f.total });
    setCreando(null);
    setLineas(f.lineas.map((l, i) => {
      const sug = r.lineas[i];
      const cant = l.cantidad * (sug?.factor || 1);
      return {
        tipo: sug?.tipo ?? "alimento",
        alimento_id: sug?.alimentoId ?? "",
        insumo_id: sug?.insumoId ?? "",
        cantidad: cantidadTexto(cant),
        precio: formatearMiles(precioConIva(l.total, cant)),
        fact: { descripcion: l.descripcion, cantidad: l.cantidad, unidad: l.unidad, total: l.total, por: sug?.por ?? null },
      };
    }));
  }

  function abrirCrear(i: number, tipo: "alimento" | "insumo") {
    const l = lineas[i];
    const nombre = l.fact?.descripcion ?? "";
    setErrorCrear(null);
    setCreando(tipo === "alimento"
      ? { i, tipo, nombre, unidad: "bulto", kg: "" }
      : { i, tipo, nombre, unidad: /caja/i.test(nombre) ? "caja" : "unidad", categoria: "medicamento" });
  }

  async function crear() {
    if (!creando) return;
    setErrorCrear(null);
    if (creando.tipo === "alimento") {
      const kg = numeroEscrito(creando.kg);
      const r = await crearAlimento({ nombre: creando.nombre, tipo: "", unidad_medida: creando.unidad, costo_unitario: "", equivalencia_g: Number.isFinite(kg) && kg > 0 ? String(Math.round(kg * 1000)) : "" });
      if (!r.ok || !r.id) { setErrorCrear(r.error ?? "No se pudo crear."); return; }
      setNuevosAlimentos((x) => [...x, { id: r.id!, nombre: creando.nombre.trim().toUpperCase(), unidad_medida: creando.unidad }]);
      cambiarLinea(creando.i, { alimento_id: r.id });
    } else {
      const r = await guardarInsumo(null, { nombre: creando.nombre, categoria: creando.categoria, unidad: creando.unidad });
      if (!r.ok || !r.id) { setErrorCrear(r.error ?? "No se pudo crear."); return; }
      setNuevosInsumos((x) => [...x, { id: r.id!, nombre: creando.nombre.trim().toUpperCase(), unidad: creando.unidad }]);
      cambiarLinea(creando.i, { insumo_id: r.id });
    }
    setCreando(null);
    router.refresh();
  }

  function limpiar() {
    setProveedorId(""); setProveedorNuevo(""); setFecha(hoy); setFactura(""); setObservaciones(""); setLineas([lineaVacia()]);
    setCargada(null); setCargaKey((k) => k + 1); setCreando(null);
  }

  const fichaCrear = (i: number) => creando && creando.i === i && (
    <div className="mt-2 rounded-lg border border-ranch-dorado/50 bg-ranch-crema/50 p-2">
      <p className="mb-1 text-xs font-bold text-ranch-marron">{creando.tipo === "alimento" ? "Nuevo alimento" : "Nuevo medicamento o insumo"}</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <input className={`${input} sm:col-span-3`} value={creando.nombre} onChange={(e) => setCreando({ ...creando, nombre: e.target.value })} placeholder="Nombre" />
        {creando.tipo === "alimento" ? (
          <>
            <input className={input} list="unidades-alimento" value={creando.unidad} onChange={(e) => setCreando({ ...creando, unidad: e.target.value })} placeholder="Unidad de compra" />
            <datalist id="unidades-alimento">{["bulto", "kg", "paca", "litro", "unidad"].map((u) => <option key={u} value={u} />)}</datalist>
            <InputNumero decimales={3} className={input} value={creando.kg} onChange={(t) => setCreando({ ...creando, kg: t })} placeholder="Kg que trae (40)" />
          </>
        ) : (
          <>
            <select className={input} value={creando.categoria} onChange={(e) => setCreando({ ...creando, categoria: e.target.value })}>
              {CATEGORIAS_INSUMO.map((c) => <option key={c} value={c}>{ETIQUETA_CATEGORIA[c]}</option>)}
            </select>
            <input className={input} list="unidades-insumo-compra" value={creando.unidad} onChange={(e) => setCreando({ ...creando, unidad: e.target.value })} placeholder="Unidad (caja, frasco…)" />
            <datalist id="unidades-insumo-compra">{UNIDADES_INSUMO.map((u) => <option key={u} value={u} />)}</datalist>
          </>
        )}
        <div className="flex gap-2">
          <button className={boton} disabled={busy || !creando.nombre.trim()} onClick={crear}>Crear</button>
          <button className={botonSec} onClick={() => setCreando(null)}>Cancelar</button>
        </div>
      </div>
      {creando.tipo === "alimento" && <p className="mt-1 text-[11px] text-ranch-marron/55">Los kg que trae una unidad sirven para llevar el inventario en kilos (un bulto de 40 kg → 40).</p>}
      {errorCrear && <p className="mt-1 text-xs text-red-700">{errorCrear}</p>}
    </div>
  );

  return (
    <>
      <section className={`mb-4 ${card} p-4`}>
        <h2 className="mb-1 font-bold text-ranch-marron">Registrar compra</h2>
        <p className="mb-3 text-xs text-ranch-marron/55">
          Se registra al <strong>recibir</strong> el pedido: el alimento entra al inventario, la factura queda como
          <strong> gasto pendiente</strong> en Gastos y el costo de cada alimento pasa a ser el precio de esta compra.
          Precios <strong>con IVA</strong>, por unidad de compra. Los medicamentos e insumos de la misma factura entran a su propio inventario.
        </p>
        <CargarFactura key={cargaKey} onLeida={aplicarFactura} />

        <div className="grid gap-3 sm:grid-cols-4">
          <select className={input} value={proveedorId} onChange={(e) => setProveedorId(e.target.value)}>
            <option value="">Proveedor…</option>
            {proveedores.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            <option value="nuevo">+ Proveedor nuevo</option>
          </select>
          {proveedorId === "nuevo" && (
            <input className={input} placeholder="Nombre del proveedor" value={proveedorNuevo} onChange={(e) => setProveedorNuevo(e.target.value)} />
          )}
          <input className={input} type="date" max={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} />
          <input className={input} placeholder="N.° de factura" value={factura} onChange={(e) => setFactura(e.target.value)} />
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs uppercase leading-tight whitespace-nowrap">
            <thead>
              <tr>
                <th className={th}>Producto</th>
                <th className={`${th} text-right`}>Cantidad</th>
                <th className={`${th} text-right`}>Precio c/u</th>
                <th className={`${th} text-right`}>Subtotal</th>
                <th className={th}></th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l, i) => {
                const a = alimentoDe(l.alimento_id);
                const ins = insumoDe(l.insumo_id);
                const precio = pesos(l.precio);
                const cambio = l.tipo === "alimento" && a && a.costo_unitario !== null && precio > 0 && precio !== a.costo_unitario;
                return (
                  <tr key={i} className={`border-t border-ranch-marron/10 align-top ${l.tipo === "otro" ? "bg-ranch-crema/30" : ""}`}>
                    <td className="py-0.5 pr-2">
                      {l.fact && (
                        <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-ranch-marron/70">
                          <span>📄 <b>{l.fact.descripcion}</b> · {formatearMiles(l.fact.cantidad)} {l.fact.unidad ?? ""} · {formatearCOP(l.fact.total)}</span>
                          {l.fact.por === "aprendido" && <span className="rounded bg-green-100 px-1 text-green-800">ya conocido</span>}
                          {l.fact.por === "parecido" && <span className="rounded bg-amber-100 px-1 text-amber-800">sugerido: confirma</span>}
                          <select className="ml-auto rounded border border-ranch-marron/20 px-1 py-0.5 text-[11px]" value={l.tipo} onChange={(e) => { cambiarLinea(i, { tipo: e.target.value as TipoLinea }); setCreando(null); }}>
                            {(Object.keys(ETIQUETA_TIPO) as TipoLinea[]).map((t) => <option key={t} value={t}>{ETIQUETA_TIPO[t]}</option>)}
                          </select>
                        </div>
                      )}
                      {l.tipo === "alimento" && (
                        <select
                          className={`${input} w-full min-w-44`} value={l.alimento_id}
                          onChange={(e) => {
                            if (e.target.value === "__nuevo") { abrirCrear(i, "alimento"); return; }
                            const nuevo = alimentoDe(e.target.value);
                            // De una factura, el precio es el de la factura; a mano, se propone el último costo.
                            cambiarLinea(i, l.fact ? { alimento_id: e.target.value } : { alimento_id: e.target.value, precio: nuevo?.costo_unitario != null ? formatearMiles(nuevo.costo_unitario) : "" });
                          }}
                        >
                          <option value="">Selecciona…</option>
                          {activos.map((x) => (
                            <option key={x.id} value={x.id} disabled={lineas.some((o, j) => j !== i && o.tipo === "alimento" && o.alimento_id === x.id)}>{x.nombre}</option>
                          ))}
                          {esSupervisor && l.fact && <option value="__nuevo">＋ Crear alimento nuevo…</option>}
                        </select>
                      )}
                      {l.tipo === "insumo" && (
                        <select className={`${input} w-full min-w-44`} value={l.insumo_id} onChange={(e) => (e.target.value === "__nuevo" ? abrirCrear(i, "insumo") : cambiarLinea(i, { insumo_id: e.target.value }))}>
                          <option value="">Medicamento o insumo…</option>
                          {listaInsumos.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                          <option value="__nuevo">＋ Crear medicamento o insumo nuevo…</option>
                        </select>
                      )}
                      {l.tipo === "otro" && <p className="text-xs text-ranch-marron/60">Va como egreso aparte, en GRANJA › OTROS (se puede reclasificar en Egresos).</p>}
                      {fichaCrear(i)}
                    </td>
                    <td className="py-0.5 pr-2 text-right">
                      {l.tipo !== "otro" && (
                        <div className="flex items-center justify-end gap-1">
                          <InputNumero decimales={3} className={`${input} w-20 text-right`} placeholder="0" value={l.cantidad} onChange={(t) => cambiarCantidad(i, t)} />
                          <span className="w-12 text-left text-xs text-ranch-marron/60">{l.tipo === "alimento" ? a?.unidad_medida ?? "" : ins?.unidad ?? ""}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-0.5 pr-2 text-right">
                      {l.tipo === "alimento" && (
                        <>
                          <InputNumero decimales={0} className={`${input} w-28 text-right`} placeholder="$" value={l.precio} onChange={(t) => cambiarLinea(i, { precio: t })} />
                          {cambio && <span className="ml-2 text-[11px] text-amber-700">antes {formatearCOP(a.costo_unitario!)}</span>}
                        </>
                      )}
                    </td>
                    <td className="py-0.5 pr-2 text-right font-semibold text-ranch-marron">{formatearCOP(l.tipo === "alimento" ? subtotal(l) : l.fact?.total ?? 0)}</td>
                    <td className="py-0.5 text-right">
                      {lineas.length > 1 && (
                        <button className={botonSec} onClick={() => { setLineas(lineas.filter((_, j) => j !== i)); setCreando(null); }}>Quitar</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-ranch-marron/20">
                <td className="py-0.5">
                  <button className={botonSec} onClick={() => setLineas([...lineas, lineaVacia()])}>+ Agregar alimento</button>
                </td>
                <td colSpan={2} className="py-2 pr-2 text-right text-xs uppercase text-ranch-marron/60">Alimentos</td>
                <td className="py-0.5 pr-2 text-right text-lg font-black text-ranch-marron">{formatearCOP(total)}</td>
                <td></td>
              </tr>
              {cargada && (
                <tr>
                  <td colSpan={5} className="pb-1 text-right text-xs text-ranch-marron/70">
                    {totalInsumos > 0 && <>Medicamentos e insumos: <b>{formatearCOP(totalInsumos)}</b> · </>}
                    {totalOtros > 0 && <>Otros gastos: <b>{formatearCOP(totalOtros)}</b> · </>}
                    Total de la factura <b>{formatearCOP(cargada.total)}</b>
                    {Math.abs(total + totalInsumos + totalOtros - cargada.total) > lineas.length + 1 && <span className="ml-1 font-semibold text-red-700">⚠️ no cuadra con lo registrado ({formatearCOP(total + totalInsumos + totalOtros)})</span>}
                  </td>
                </tr>
              )}
            </tfoot>
          </table>
        </div>

        <input className={`${input} mt-3 w-full`} placeholder="Observaciones (opcional)" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} />
        <button
          className={`${boton} mt-3`} disabled={busy}
          onClick={async () => {
            const factor = (l: LineaForm) => { const c = numeroEscrito(l.cantidad); return l.fact && Number.isFinite(c) ? c / l.fact.cantidad : null; };
            const ok = await correr(() => registrarCompraAlimento({
              proveedor_id: proveedorId && proveedorId !== "nuevo" ? proveedorId : null,
              proveedor_nombre: proveedorId === "nuevo" ? proveedorNuevo : null,
              fecha, numero_factura: factura, observaciones,
              lineas: lineas.filter((l) => l.tipo === "alimento").map((l) => ({
                alimento_id: l.alimento_id, cantidad: l.cantidad, precio_unitario: l.precio,
                descripcion_factura: l.fact?.descripcion ?? null, subtotal_factura: l.fact?.total ?? null, factor: factor(l),
              })),
              insumos_lineas: lineas.filter((l) => l.tipo === "insumo" && l.fact).map((l) => ({
                insumo_id: l.insumo_id, cantidad: numeroEscrito(l.cantidad), total: l.fact!.total, descripcion_factura: l.fact!.descripcion, factor: factor(l),
              })),
              archivo_id: cargada?.archivoId ?? null, proveedor_nit: cargada?.nit ?? null, fecha_vencimiento: cargada?.vence ?? null,
              otras_lineas: lineas.filter((l) => l.tipo === "otro" && l.fact).map((l) => ({ descripcion: l.fact!.descripcion, total: l.fact!.total })),
            }), "Compra registrada: el inventario subió y la factura quedó pendiente de pago.");
            if (ok) limpiar();
          }}
        >Registrar compra</button>
      </section>

      <div className={`overflow-x-auto ${card}`}>
        <table className="w-full text-left text-xs uppercase leading-tight whitespace-nowrap">
          <thead className="bg-ranch-crema/60">
            <tr>
              <th className={th}>Fecha</th>
              <th className={th}>Proveedor</th>
              <th className={th}>Factura</th>
              <th className={th}>Alimentos</th>
              <th className={`${th} text-right`}>Total</th>
              <th className={th}>Gasto</th>
              <th className={th}></th>
            </tr>
          </thead>
          <tbody>
            {compras.map((c) => (
              <FilaCompra
                key={c.id} c={c} busy={busy} correr={correr} esAdmin={esAdmin}
                abierta={abierta === c.id} alternar={() => setAbierta(abierta === c.id ? null : c.id)}
                anulando={anulando?.id === c.id ? anulando : null} setAnulando={setAnulando}
              />
            ))}
            {compras.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-ranch-marron/50 normal-case">Todavía no se ha registrado ninguna compra.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function FilaCompra({
  c, busy, correr, esAdmin, abierta, alternar, anulando, setAnulando,
}: {
  c: CompraVista; busy: boolean; correr: Comun["correr"]; esAdmin: boolean; abierta: boolean; alternar: () => void;
  anulando: { id: string; motivo: string } | null; setAnulando: (v: { id: string; motivo: string } | null) => void;
}) {
  const anulada = c.estado === "anulada";
  return (
    <>
      <tr className={`border-t border-ranch-marron/10 ${anulada ? "opacity-50" : ""}`}>
        <td className="whitespace-nowrap px-3 py-0.5 text-ranch-marron/70">{fechaAMD(c.fecha)}</td>
        <td className="px-3 py-0.5 font-semibold text-ranch-marron">{c.proveedor}</td>
        <td className="px-3 py-0.5 text-ranch-marron/70">{c.numero_factura ?? "—"}</td>
        <td className="px-3 py-0.5 text-ranch-marron/70">
          <button className="text-left underline decoration-dotted" onClick={alternar}>
            {c.lineas.length === 1 ? c.lineas[0].alimento : `${c.lineas.length} alimentos`}
          </button>
        </td>
        <td className="px-3 py-0.5 text-right font-semibold text-ranch-marron">{formatearCOP(c.total)}</td>
        <td className="px-3 py-0.5">
          {anulada ? (
            <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">anulada</span>
          ) : (
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c.estadoGasto === "pagado" ? "bg-ranch-verde/15 text-ranch-verde" : "bg-amber-100 text-amber-700"}`}>
              {c.estadoGasto ?? "—"}
            </span>
          )}
        </td>
        <td className="px-3 py-0.5 text-right">
          {esAdmin && !anulada && (
            <button className={botonSec} onClick={() => setAnulando(anulando ? null : { id: c.id, motivo: "" })}>Anular</button>
          )}
          {anulada && <span className="text-xs text-ranch-marron/45">{c.motivo_anulacion}</span>}
        </td>
      </tr>
      {abierta && (
        <tr className="border-t border-ranch-marron/5 bg-ranch-crema/30">
          <td colSpan={7} className="px-3 py-3">
            <ul className="space-y-1 text-sm text-ranch-marron/80">
              {c.lineas.map((l, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-2">
                  <span><strong>{l.alimento}</strong> · {l.cantidadTexto} · {formatearCOP(l.precio_unitario)} por {l.unidad}</span>
                  <span className="font-semibold">{formatearCOP(l.subtotal)}</span>
                </li>
              ))}
            </ul>
            {c.observaciones && <p className="mt-2 text-xs text-ranch-marron/55">{c.observaciones}</p>}
          </td>
        </tr>
      )}
      {anulando && (
        <tr className="border-t border-ranch-marron/5 bg-ranch-crema/30">
          <td colSpan={7} className="px-3 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <input className={`${input} flex-1`} placeholder="Motivo de la anulación (obligatorio)" value={anulando.motivo} onChange={(e) => setAnulando({ ...anulando, motivo: e.target.value })} />
              <button
                className={boton} disabled={busy}
                onClick={async () => { if (await correr(() => anularCompraAlimento(c.id, anulando.motivo), "Compra anulada: el alimento salió del inventario y el gasto quedó anulado.")) setAnulando(null); }}
              >Anular compra</button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

// ------------------------------------------------------------------ DIETA

function Dieta({
  busy, correr, esSupervisor, raciones, animales, categorias, alimentos,
}: Comun & { raciones: RacionVista[]; animales: AnimalVista[]; categorias: { id: string; nombre: string }[]; alimentos: AlimentoVista[] }) {
  const [nueva, setNueva] = useState({ destino: "animal" as "animal" | "categoria", destino_id: "", alimento_id: "", cantidad: "", unidad: "g", modo: "grupal", frecuencia: "diaria", horario: "", observaciones: "", franjas: [] as string[] });
  const [abierto, setAbierto] = useState(false);
  const [edicion, setEdicion] = useState<{ id: string; cantidad: string; unidad: string; modo: string; frecuencia: string; horario: string; franjas: string[] } | null>(null);
  const activos = alimentos.filter((a) => a.activo);

  // Filtros y orden alfabético (destino y luego alimento).
  const [fBuscar, setFBuscar] = useState("");
  const [fCategoria, setFCategoria] = useState("");
  const [fAlimento, setFAlimento] = useState("");
  const [fEstado, setFEstado] = useState<"activas" | "inactivas" | "todas">("activas");
  const [fTipo, setFTipo] = useState("");
  const categoriaDe = useMemo(() => new Map(animales.map((a) => [a.id, a.categoria_id])), [animales]);
  const sinTilde = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const visibles = useMemo(() => {
    const palabras = sinTilde(fBuscar).split(/\s+/).filter(Boolean);
    return raciones
      .filter((r) => (fEstado === "todas" ? true : fEstado === "activas" ? r.activo : !r.activo))
      .filter((r) => !fCategoria || (r.esGrupo ? categoriaDe.get(r.destino_id) : r.destino_id) === fCategoria)
      .filter((r) => !fAlimento || r.alimento_id === fAlimento)
      .filter((r) => !fTipo || r.tipo === fTipo)
      .filter((r) => {
        if (!palabras.length) return true;
        const t = sinTilde(`${r.destino} ${r.alimento} ${r.observaciones ?? ""} ${r.turnosTexto ?? ""}`);
        return palabras.every((w) => t.includes(w));
      })
      .sort((a, b) => a.destino.localeCompare(b.destino, "es") || a.alimento.localeCompare(b.alimento, "es"));
  }, [raciones, fBuscar, fCategoria, fAlimento, fEstado, fTipo, categoriaDe]);
  const filtrandoDieta = !!(fBuscar || fCategoria || fAlimento || fTipo || fEstado !== "activas");
  const alimentosConRacion = useMemo(() => {
    const ids = new Set(raciones.map((r) => r.alimento_id));
    return alimentos.filter((a) => ids.has(a.id)).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [raciones, alimentos]);

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-bold text-ranch-marron">Dieta ({filtrandoDieta ? `${visibles.length} de ${raciones.filter((r) => r.activo).length}` : raciones.filter((r) => r.activo).length} raciones activas)</h2>
        <div className="flex gap-2">
          <a href="/admin/granja/dietas" className={botonSec}>Cuadro de dietas</a>
          {esSupervisor && <button onClick={() => setAbierto(!abierto)} className={botonSec}>{abierto ? "Cerrar" : "+ Nueva ración"}</button>}
        </div>
      </div>

      {abierto && esSupervisor && (
        <section className={`mb-4 ${card} p-4`}>
          <div className="grid gap-3 sm:grid-cols-3">
            <select className={input} value={nueva.destino} onChange={(e) => setNueva({ ...nueva, destino: e.target.value as "animal" | "categoria", destino_id: "" })}>
              <option value="animal">Para un grupo</option>
              <option value="categoria">Para toda una categoría</option>
            </select>
            <select className={input} value={nueva.destino_id} onChange={(e) => setNueva({ ...nueva, destino_id: e.target.value })}>
              <option value="">{nueva.destino === "animal" ? "Grupo…" : "Categoría…"}</option>
              {(nueva.destino === "animal" ? animales.map((a) => ({ id: a.id, nombre: `${a.nombre} (${a.cantidad})` })) : categorias).map((x) => (
                <option key={x.id} value={x.id}>{x.nombre}</option>
              ))}
            </select>
            <select className={input} value={nueva.alimento_id} onChange={(e) => setNueva({ ...nueva, alimento_id: e.target.value })}>
              <option value="">Alimento…</option>
              {activos.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
            </select>

            <InputNumero decimales={3} className={input} placeholder="Cantidad en g (heno: pacas)" value={nueva.cantidad} onChange={(t) => setNueva({ ...nueva, cantidad: t })} />
            <span className="flex items-center rounded-lg border border-ranch-marron/20 bg-white px-3 text-sm text-ranch-marron/70">{unidadDeAlimento(activos.find((a) => a.id === nueva.alimento_id))}</span>
            <select className={input} value={nueva.modo} onChange={(e) => setNueva({ ...nueva, modo: e.target.value })}>
              <option value="grupal">Grupal — total para el lote</option>
              <option value="individual">Individual — por cabeza</option>
            </select>

            <select className={input} value={nueva.frecuencia} onChange={(e) => setNueva({ ...nueva, frecuencia: e.target.value })}>
              {["diaria", "semanal", "quincenal", "mensual"].map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <input className={input} placeholder="Horario (6:00 a.m. y 4:00 p.m.)" value={nueva.horario} onChange={(e) => setNueva({ ...nueva, horario: e.target.value })} />
            <input className={input} placeholder="Observaciones" value={nueva.observaciones} onChange={(e) => setNueva({ ...nueva, observaciones: e.target.value })} />
          </div>
          <div className="mt-3"><SelectorTurnos valor={nueva.franjas} onChange={(f) => setNueva({ ...nueva, franjas: f })} /></div>
          <p className="mt-2 text-xs text-ranch-marron/55">
            <strong>Individual</strong> multiplica la cantidad por las cabezas del grupo (800 g × 10 perros = 8 kg/día).
            <strong> Grupal</strong> es el total que se sirve, sin importar cuántos sean.
          </p>
          <button
            className={`${boton} mt-3`} disabled={busy}
            onClick={async () => {
              const ok = await correr(() => crearRacion(nueva), "Ración creada.");
              if (ok) setNueva({ ...nueva, destino_id: "", alimento_id: "", cantidad: "", horario: "", observaciones: "" });
            }}
          >Crear ración</button>
        </section>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className={`${input} w-56`} placeholder="Buscar animal, grupo o alimento…" value={fBuscar} onChange={(e) => setFBuscar(e.target.value)} />
        <select className={input} value={fCategoria} onChange={(e) => setFCategoria(e.target.value)}>
          <option value="">Todas las categorías</option>
          {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <select className={input} value={fAlimento} onChange={(e) => setFAlimento(e.target.value)}>
          <option value="">Todos los alimentos</option>
          {alimentosConRacion.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
        </select>
        <select className={input} value={fTipo} onChange={(e) => setFTipo(e.target.value)}>
          <option value="">Dieta y extras</option>
          <option value="dieta">Solo dieta</option>
          <option value="suplemento">Solo extras (fuera de dieta)</option>
        </select>
        <select className={input} value={fEstado} onChange={(e) => setFEstado(e.target.value as "activas" | "inactivas" | "todas")}>
          <option value="activas">Activas</option>
          <option value="inactivas">Inactivas</option>
          <option value="todas">Todas</option>
        </select>
        {filtrandoDieta && (
          <button className={botonSec} onClick={() => { setFBuscar(""); setFCategoria(""); setFAlimento(""); setFTipo(""); setFEstado("activas"); }}>Limpiar</button>
        )}
      </div>

      <div className={`overflow-x-auto ${card}`}>
        <table className="w-full text-left text-xs uppercase leading-tight whitespace-nowrap">
          <thead className="bg-ranch-crema/60">
            <tr>
              <th className={th}>Destino</th>
              <th className={th}>Alimento</th>
              <th className={th}>Ración</th>
              <th className={th}>Modo</th>
              <th className={`${th} text-right`}>Consumo/día</th>
              <th className={`${th} text-right`}>Costo/mes</th>
              <th className={th}></th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((r) => {
              const editando = edicion?.id === r.id;
              return (
                <tr key={r.id} className={`border-t border-ranch-marron/10 ${r.activo ? "" : "opacity-50"}`}>
                  <td className="px-3 py-0.5 font-semibold text-ranch-marron">
                    {r.destino}
                    <span className="ml-2 text-xs font-normal text-ranch-marron/50">{r.esGrupo ? "grupo" : "categoría"} · {formatearNumero(r.cabezas)} {r.cabezas === 1 ? "cabeza" : "cabezas"}</span>
                  </td>
                  <td className="px-3 py-0.5 text-ranch-marron/70">
                    {r.alimento}
                    {r.tipo === "suplemento" && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800" title={r.vigencia ?? ""}>+ extra</span>}
                    {r.tipo === "suplemento" && r.vigencia && <span className="ml-2 text-[11px] text-ranch-marron/45">{r.vigencia}</span>}
                  </td>
                  <td className="px-3 py-0.5 text-ranch-marron/70">
                    {editando && edicion ? (
                      <span className="flex gap-1">
                        <InputNumero decimales={3} className={`${input} w-20`} value={edicion.cantidad} onChange={(t) => setEdicion({ ...edicion, cantidad: t })} />
                        <span className="self-center text-xs text-ranch-marron/60">{r.unidadConsumo}</span>
                        <SelectorTurnos valor={edicion.franjas} onChange={(f) => setEdicion({ ...edicion, franjas: f })} />
                        <select className={input} value={edicion.frecuencia} onChange={(e) => setEdicion({ ...edicion, frecuencia: e.target.value })}>
                          {["diaria", "semanal", "quincenal", "mensual"].map((f) => <option key={f} value={f}>{f}</option>)}
                        </select>
                      </span>
                    ) : (
                      <>
                        {r.cantidadConsumo} {r.unidadConsumo} · {r.frecuencia}{r.turnosTexto && <span className="ml-1 rounded-full bg-ranch-marron/10 px-2 py-0.5 text-[10px] font-semibold text-ranch-marron">{r.turnosTexto}</span>}
                        {r.horario && <span className="ml-2 text-xs text-ranch-marron/45">{r.horario}</span>}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-0.5">
                    {editando && edicion ? (
                      <select className={input} value={edicion.modo} onChange={(e) => setEdicion({ ...edicion, modo: e.target.value })}>
                        <option value="grupal">grupal</option>
                        <option value="individual">individual</option>
                      </select>
                    ) : (
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${r.modo === "individual" ? "bg-ranch-marron/10 text-ranch-marron" : "bg-ranch-verde/15 text-ranch-verde"}`}>
                        {r.modo === "individual" ? "por cabeza" : "al lote"}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-0.5 text-right text-ranch-marron/70">
                    {r.diarioTexto ?? <span className="text-amber-600">falta equivalencia</span>}
                  </td>
                  <td className="px-3 py-0.5 text-right font-semibold text-ranch-marron">
                    {r.costoMensual !== null ? formatearCOP(r.costoMensual) : "—"}
                  </td>
                  <td className="px-3 py-0.5">
                    <div className="flex flex-nowrap justify-end gap-1">
                      {editando && edicion ? (
                        <>
                          <button className={botonSec} disabled={busy} onClick={async () => { if (await correr(() => editarRacion(r.id, { ...edicion, cantidad: edicion.cantidad === r.cantidadConsumo ? undefined : edicion.cantidad }), "Ración actualizada.")) setEdicion(null); }}>Guardar</button>
                          <button className={botonSec} onClick={() => setEdicion(null)}>Cancelar</button>
                        </>
                      ) : (
                        esSupervisor && (
                        <>
                          <button className={botonIcono} title="Editar ración" aria-label="Editar" onClick={() => setEdicion({ id: r.id, cantidad: r.cantidadConsumo, unidad: r.unidadConsumo, modo: r.modo, frecuencia: r.frecuencia, horario: r.horario ?? "", franjas: r.franjas })}>✏️</button>
                          <button className={`${botonIcono} ${r.activo ? "border-red-300 hover:bg-red-50" : ""}`} disabled={busy} title={r.activo ? "Desactivar ración" : "Activar ración"} aria-label={r.activo ? "Desactivar" : "Activar"} onClick={() => correr(() => cambiarEstadoRacion(r.id, !r.activo), r.activo ? "Ración desactivada." : "Ración activada.")}>{r.activo ? "⛔" : "✅"}</button>
                        </>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {visibles.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-ranch-marron/50 normal-case">{raciones.length === 0 ? "No hay raciones definidas." : "Ninguna ración coincide con el filtro."}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ BITÁCORA

function Bitacora({
  busy, correr, esAdmin, esSupervisor, hoy, bitacora, animales, alimentos, empleados, kpis,
}: Comun & {
  hoy: string;
  bitacora: BitacoraVista[]; raciones: RacionVista[]; animales: AnimalVista[];
  alimentos: AlimentoVista[]; empleados: { id: string; nombre: string }[];
  kpis: { entregasHoy: number; costoHoy: number; racionesDiariasActivas: number };
}) {
  const [anulando, setAnulando] = useState<{ id: string; motivo: string } | null>(null);
  const [version, setVersion] = useState(0);

  return (
    <>
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Kpi label="Entregas hoy" valor={formatearMiles(kpis.entregasHoy)} />
        <Kpi label="Raciones diarias" valor={formatearMiles(kpis.racionesDiariasActivas)} />
        <Kpi label="Costo de hoy" valor={formatearCOP(kpis.costoHoy)} />
      </div>

      <PlanillaAlimentacion hoy={hoy} busy={busy} correr={correr} empleados={empleados} version={version} animales={animales} alimentos={alimentos} esSupervisor={esSupervisor} />

      <div className={`overflow-x-auto ${card}`}>
        <table className="w-full text-left text-xs uppercase leading-tight whitespace-nowrap">
          <thead className="bg-ranch-crema/60">
            <tr>
              <th className={th}>Fecha</th>
              <th className={th}>Destino</th>
              <th className={th}>Alimento</th>
              <th className={`${th} text-right`}>Entregado</th>
              <th className={`${th} text-right`}>Planeado</th>
              <th className={`${th} text-right`}>Costo</th>
              <th className={th}>Estado</th>
              <th className={th}></th>
            </tr>
          </thead>
          <tbody>
            {bitacora.map((b) => (
              <>
                <tr key={b.id} className={`border-t border-ranch-marron/10 ${b.anulado ? "opacity-50 line-through" : ""}`}>
                  <td className="px-3 py-0.5 text-ranch-marron/60">
                    {fechaAMD(b.fecha)}
                    {b.franja && (
                      <span className="ml-2 rounded-full bg-ranch-verde/15 px-2 py-0.5 text-[10px] font-semibold text-ranch-verde">
                        {b.automatico ? "auto" : "turno"} {b.franja}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-0.5 font-semibold text-ranch-marron">
                    {b.destino}
                    {b.recinto && <span className="ml-2 text-xs font-normal text-ranch-marron/45">{b.recinto}</span>}
                  </td>
                  <td className="px-3 py-0.5 text-ranch-marron/70">{b.alimento}</td>
                  <td className="px-3 py-0.5 text-right text-ranch-marron">{b.entregadaTexto}</td>
                  <td className="px-3 py-0.5 text-right text-ranch-marron/60">
                    {b.planeadaTexto ?? "—"}
                    {b.cumple === false && <span className="ml-2 text-xs font-semibold text-amber-600">por debajo</span>}
                  </td>
                  <td className="px-3 py-0.5 text-right text-ranch-marron/70">{b.costo !== null ? formatearCOP(b.costo) : "—"}</td>
                  <td className="px-3 py-0.5">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${b.estado === "realizada" ? "bg-ranch-verde/15 text-ranch-verde" : b.estado === "parcial" ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>
                      {b.estado}
                    </span>
                    {b.motivo && <span className="ml-2 inline-block max-w-[260px] truncate align-bottom text-xs text-ranch-marron/45" title={b.motivo ?? undefined}>{b.motivo}</span>}
                  </td>
                  <td className="px-3 py-0.5 text-right">
                    {esAdmin && !b.anulado && (
                      <button className={botonSec} onClick={() => setAnulando(anulando?.id === b.id ? null : { id: b.id, motivo: "" })}>Anular</button>
                    )}
                    {b.anulado && <span className="text-xs text-ranch-marron/45">{b.motivo_anulacion}</span>}
                  </td>
                </tr>
                {anulando?.id === b.id && (
                  <tr key={`${b.id}-anular`} className="border-t border-ranch-marron/5 bg-ranch-crema/30">
                    <td colSpan={8} className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <input className={`${input} flex-1`} placeholder="Motivo de la anulación (obligatorio)" value={anulando.motivo} onChange={(e) => setAnulando({ ...anulando, motivo: e.target.value })} />
                        <button
                          className={boton} disabled={busy}
                          onClick={async () => { if (await correr(() => anularAlimentacion(b.id, anulando.motivo), "Registro anulado y alimento devuelto al inventario.")) { setAnulando(null); setVersion((v) => v + 1); } }}
                        >Anular</button>
                      </div>
                    </td>
                  </tr>
                )}
              </>
            ))}
            {bitacora.length === 0 && (
              <tr><td colSpan={8} className="px-3 py-6 text-center text-ranch-marron/50 normal-case">Todavía no se ha registrado ninguna alimentación.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ util

function Kpi({ label, valor, alerta }: { label: string; valor: string; alerta?: boolean }) {
  return (
    <div className={`rounded-2xl border-2 bg-white p-3 text-center shadow-sm ${alerta ? "border-amber-300" : "border-ranch-marron/15"}`}>
      <p className={`text-xl font-black ${alerta ? "text-amber-700" : "text-ranch-marron"}`}>{valor}</p>
      <p className="text-[11px] uppercase tracking-wide text-ranch-marron/50">{label}</p>
    </div>
  );
}
