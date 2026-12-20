// El despacho del día como correo HTML (tablas simples con estilos en línea). Puro.
import { textoDespacho, type Despacho } from "./despacho";
import { ETIQUETA_FRANJA } from "./planilla";
import { textoCompra } from "./unidades";

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const th = 'style="border:1px solid #c9b8a6;background:#f3ead9;padding:4px 6px;text-align:left;font-size:11px;text-transform:uppercase"';
const td = 'style="border:1px solid #e0d4c4;padding:4px 6px;font-size:12px"';
const tdd = 'style="border:1px solid #e0d4c4;padding:4px 6px;font-size:12px;text-align:right;white-space:nowrap"';
const FRANJAS = ["07:00", "12:00", "16:00"] as const;

export function fechaLargaDespacho(f: string): string {
  const d = new Date(`${f}T12:00:00-05:00`);
  return `${DIAS[d.getUTCDay()]} ${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;
}

export function despachoHtml(d: Despacho, enlace: string): string {
  const faltan = d.alimentos.filter((a) => a.falta);
  const filas = d.alimentos.map((a) => `<tr${a.falta ? ' style="background:#fdecec"' : ""}>
    <td ${td}><b>${esc(a.alimento.nombre)}</b></td>
    ${FRANJAS.map((f) => `<td ${tdd}>${textoDespacho(a.porTurno[f], a.alimento)}</td>`).join("")}
    <td ${tdd}><b>${textoDespacho(a.total, a.alimento)}</b></td>
    <td ${tdd}>${textoCompra(a.total, a.alimento)}</td>
    <td ${tdd}>${a.existencia === null ? "—" : textoCompra(Math.max(0, a.existencia), a.alimento)}${a.falta ? " ⚠" : ""}</td>
  </tr>`).join("");
  const turnos = d.turnos.map((t) => `<h3 style="font-size:13px;margin:14px 0 4px">${ETIQUETA_FRANJA[t.franja]}</h3>
    <table style="border-collapse:collapse"><tr><th ${th}>Categoría</th><th ${th}>Alimento</th><th ${th}>Cantidad</th></tr>
    ${t.lineas.map((l) => `<tr${l.suplemento ? ' style="background:#fff6e0"' : ""}><td ${td}>${esc(l.categoria)}${l.suplemento ? " · SUPL." : ""}</td><td ${td}>${esc(l.alimento.nombre)}</td><td ${tdd}>${textoDespacho(l.base, l.alimento)}</td></tr>`).join("")}
    </table>`).join("");
  return `<div style="font-family:Arial,sans-serif;color:#3b2a1a">
  <h2 style="font-size:16px;margin:0 0 4px;text-transform:uppercase">Despacho de alimentos — ${fechaLargaDespacho(d.fecha)}</h2>
  <p style="font-size:12px;margin:0 0 10px">Lo que sale de bodega para la planilla del día (dietas y suplementos vigentes).</p>
  ${faltan.length ? `<p style="font-size:12px;font-weight:bold;color:#b42318;margin:0 0 10px">⚠ NO ALCANZA EN BODEGA: ${faltan.map((a) => esc(a.alimento.nombre)).join(", ")}</p>` : ""}
  ${d.alimentos.length === 0 ? "<p>No hay dietas vigentes para hoy.</p>" : `<table style="border-collapse:collapse">
    <tr><th ${th}>Alimento</th>${FRANJAS.map((f) => `<th ${th}>${ETIQUETA_FRANJA[f]}</th>`).join("")}<th ${th}>Total día</th><th ${th}>Unidad de compra</th><th ${th}>En bodega</th></tr>
    ${filas}</table>
  <h2 style="font-size:14px;margin:18px 0 0;text-transform:uppercase">Por turno y categoría</h2>${turnos}`}
  <p style="font-size:12px;margin-top:16px"><a href="${esc(enlace)}">Ver e imprimir en la app</a></p>
</div>`;
}
