// Carga a la app el SALDO PENDIENTE de los bonos empresariales 2026 que lleva el Excel del dueño,
// para redimirlos en taquilla con «Redimir bono» hasta el 31-dic-2026 (lo que quede se cierra como
// ingreso del parque el 1-ene). En la misma corrida retira los tipos viejos de bono de la taquilla.
//
//   npm run bonos:importar-2026 -- "<ruta.xlsx>"              → muestra qué haría (no escribe nada)
//   npm run bonos:importar-2026 -- "<ruta.xlsx>" --confirmar  → lo hace
//
// Reglas en decisiones.md («Bonos 2026: carga del saldo pendiente»). Idempotente: un lote 2026/N que
// ya existe en la app no se toca (se informa); se puede volver a correr sin duplicar nada.
// Cada lote va en su propia transacción (crearEntregaBono: validación, bloqueos y auditoría de la app).
import "dotenv/config";
import { readFileSync } from "node:fs";
import { prisma } from "../lib/db";
import { registrarAuditoria } from "../lib/audit";
import { fechaBogota } from "../lib/tiempo";
import { crearEntregaBono } from "../lib/bonos/bonos-bd";
import { valorVigente } from "../lib/bonos/bonos";
import { CODIGOS_BONOS_VIEJOS, CODIGO_TIPO_BONO } from "../lib/bonos/taquilla";
import {
  leerLibro, calcularSaldos, lotesConSaldo, clavePaquete, empresaCoincide, normalizarTexto, tipoClienteSugerido, type LoteSaldo,
} from "../lib/bonos/importar-2026";

const ANIO = 2026;
/** Hasta qué día trae datos el Excel (las redenciones posteriores no están en él). */
const CORTE_EXCEL = "2026-12-20";
const OBSERVACION = `SALDO PENDIENTE CARGADO DEL EXCEL AL ${CORTE_EXCEL}`;
const USUARIO = "importacion-bonos-2026";

const args = process.argv.slice(2);
const CONFIRMAR = args.includes("--confirmar");
const RUTA = args.find((a) => !a.startsWith("--"));

const cop = (n: number) => "$ " + n.toLocaleString("es-CO");
const num = (n: number) => n.toLocaleString("es-CO");
const dia = (d: Date) => d.toISOString().slice(0, 10);

function base(): string {
  try {
    const h = new URL(process.env.DATABASE_URL ?? "").hostname;
    return ["localhost", "127.0.0.1", "::1", "postgres"].includes(h) ? "base LOCAL" : "base de PRODUCCIÓN (" + h + ")";
  } catch { return "base desconocida"; }
}

async function main() {
  if (!RUTA) {
    console.error('Uso: npm run bonos:importar-2026 -- "<ruta del Excel>" [--confirmar]');
    process.exit(1);
  }
  const hoy = fechaBogota();
  console.log(`Bonos 2026 · carga del saldo pendiente · ${base()} · hoy ${hoy}`);
  console.log(CONFIRMAR ? "MODO: se GUARDA en la base.\n" : "MODO: simulación, no se guarda nada (agrega --confirmar para guardar).\n");

  // ---------------------------------------------------------------- 1. Excel → saldos
  const libro = leerLibro(readFileSync(RUTA));
  const calc = calcularSaldos(libro.ventas, libro.redenciones, ANIO);
  const aCargar = lotesConSaldo(calc.lotes);
  console.log(`Excel: ${libro.ventas.length} filas de entrega, ${libro.redenciones.length} de redención.`);
  console.log(`Entregado ${num(calc.totales.entregado)} · redimido contra lotes con entrega ${num(calc.totales.redimidoContado)} · pendiente ${num(calc.totales.pendiente)} bonos en ${aCargar.length} lotes.\n`);

  const bloqueos: string[] = [];

  // ---------------------------------------------------------------- 2. Paquetes del catálogo
  const paquetes = await prisma.paqueteBono.findMany({ include: { valores: true } });
  const paqueteDe = new Map(paquetes.map((p) => [clavePaquete(p.nombre), p]));
  for (const l of aCargar) {
    for (const x of l.lineas) {
      const p = paqueteDe.get(x.paquete);
      if (!p) { bloqueos.push(`El paquete «${x.paquete}» (lote ${l.lote}) no existe en el catálogo: corre primero npm run bonos:paquetes.`); continue; }
      if (!p.activo) { bloqueos.push(`El paquete ${p.nombre} está inactivo (lote ${l.lote}).`); continue; }
      const v = valorVigente(p.valores.map((y) => ({ valorParque: y.valor_parque, valorRestaurante: y.valor_restaurante, vigenteDesde: dia(y.vigente_desde), vigenteHasta: y.vigente_hasta ? dia(y.vigente_hasta) : null })), l.fechaEntrega);
      if (!v) bloqueos.push(`El paquete ${p.nombre} no tiene valor vigente al ${l.fechaEntrega} (lote ${l.lote}).`);
      else if (v.valorParque !== x.valorParque || v.valorRestaurante !== x.valorRestaurante) {
        bloqueos.push(`Lote ${l.lote} ${p.nombre}: el Excel dice parque ${cop(x.valorParque)} / restaurante ${cop(x.valorRestaurante)} y el catálogo al ${l.fechaEntrega} ${cop(v.valorParque)} / ${cop(v.valorRestaurante)}.`);
      }
    }
  }

  // ---------------------------------------------------------------- 3. Empresas
  const clientes = await prisma.clienteCredito.findMany({ select: { id: true, nombre: true, activo: true } });
  const empresas = [...new Set(aCargar.map((l) => l.empresa))].sort();
  const clienteDe = new Map<string, { id: string | null; nombre: string; crear: boolean }>();
  console.log("EMPRESAS");
  for (const e of empresas) {
    const c = clientes.filter((x) => empresaCoincide(e, x.nombre));
    if (c.length === 1) {
      if (!c[0].activo) bloqueos.push(`La empresa ${c[0].nombre} está inactiva en la app: actívala antes de cargar.`);
      clienteDe.set(e, { id: c[0].id, nombre: c[0].nombre, crear: false });
      console.log(`  = ${e} → ya existe: ${c[0].nombre}${c[0].activo ? "" : " (INACTIVA)"}`);
    } else if (c.length === 0) {
      clienteDe.set(e, { id: null, nombre: e, crear: true });
      console.log(`  + ${e} → se crea (tipo ${tipoClienteSugerido(e)}, sin NIT)`);
    } else {
      bloqueos.push(`La empresa ${e} coincide con varios clientes de la app (${c.map((x) => x.nombre).join(" | ")}): deja uno solo o renómbralos.`);
      console.log(`  ? ${e} → AMBIGUA: ${c.map((x) => x.nombre).join(" | ")}`);
    }
  }

  // ---------------------------------------------------------------- 4. Lotes que ya existen
  const existentes = await prisma.loteBono.findMany({ where: { anio: ANIO, numero: { in: aCargar.map((l) => l.lote) } }, include: { cliente: { select: { nombre: true } } } });
  const yaEsta = new Map(existentes.map((x) => [x.numero, x]));
  const nuevos: LoteSaldo[] = aCargar.filter((l) => !yaEsta.has(l.lote));

  // ---------------------------------------------------------------- 5. Resumen por empresa
  console.log("\nPOR EMPRESA (saldo pendiente a cargar)");
  console.log("  " + "EMPRESA".padEnd(14) + "LOTES".padStart(6) + "BONOS".padStart(8) + "PARQUE".padStart(17) + "RESTAURANTE".padStart(17));
  const tot = { lotes: 0, bonos: 0, parque: 0, rest: 0 };
  for (const e of empresas) {
    const ls = aCargar.filter((l) => l.empresa === e);
    const b = ls.flatMap((l) => l.lineas);
    const s = { lotes: ls.length, bonos: b.reduce((t, x) => t + x.saldo, 0), parque: b.reduce((t, x) => t + x.saldo * x.valorParque, 0), rest: b.reduce((t, x) => t + x.saldo * x.valorRestaurante, 0) };
    tot.lotes += s.lotes; tot.bonos += s.bonos; tot.parque += s.parque; tot.rest += s.rest;
    console.log("  " + e.padEnd(14) + String(s.lotes).padStart(6) + num(s.bonos).padStart(8) + cop(s.parque).padStart(17) + cop(s.rest).padStart(17));
  }
  console.log("  " + "TOTAL".padEnd(14) + String(tot.lotes).padStart(6) + num(tot.bonos).padStart(8) + cop(tot.parque).padStart(17) + cop(tot.rest).padStart(17));
  console.log("  (El restaurante es informativo: si vencen, el ingreso del parque es solo la parte de parque.)");

  console.log("\nDETALLE POR LOTE (entregado − redimido = saldo)");
  for (const l of aCargar) {
    const ya = yaEsta.get(l.lote);
    const marca = ya ? `  YA EXISTE en la app (de ${ya.cliente.nombre}): NO se toca` : "";
    console.log(`  Lote ${l.lote}/${ANIO} · ${l.empresa} · entrega ${l.fechaEntrega} · vence ${l.vence}${marca}`);
    for (const x of l.lineas) {
      console.log(`      ${(paqueteDe.get(x.paquete)?.nombre ?? x.paquete).padEnd(20)} ${String(x.entregado).padStart(5)} − ${String(x.redimido).padStart(5)} = ${String(x.saldo).padStart(5)}  × ${cop(x.valorParque)} / ${cop(x.valorRestaurante)}${x.descripcion ? "  · " + x.descripcion : ""}`);
    }
  }
  const sinSaldo = calc.lotes.filter((l) => !aCargar.some((a) => a.lote === l.lote));
  if (sinSaldo.length) console.log(`  Lotes sin saldo (no se cargan): ${sinSaldo.map((l) => l.lote).join(", ")}`);

  console.log(`\nREDENCIONES IGNORADAS (contra lotes o paquetes sin entrega en el Excel): ${num(calc.ignoradas.reduce((t, x) => t + x.cantidad, 0))} bonos`);
  for (const g of calc.ignoradas) console.log(`  Lote ${g.lote} ${g.paquete}: ${num(g.cantidad)} (${g.motivo})`);

  const avisos = [...libro.avisos, ...calc.avisos];
  if (avisos.length) { console.log("\nDIFERENCIAS Y AVISOS DEL EXCEL"); for (const a of avisos) console.log("  · " + a); }

  // ---------------------------------------------------------------- 6. Tipos viejos de taquilla
  const tipos = await prisma.tipoVisitante.findMany({ select: { id: true, codigo: true, nombre: true, activo: true } });
  const viejos = tipos.filter((t) => (CODIGOS_BONOS_VIEJOS as readonly string[]).includes(t.codigo));
  console.log("\nTIPOS VIEJOS DE BONO EN TAQUILLA (desde ya, los bonos 2026 se redimen solo con «Redimir bono»)");
  for (const c of CODIGOS_BONOS_VIEJOS) {
    const t = viejos.find((x) => x.codigo === c);
    console.log(`  ${c.padEnd(17)} ${t ? `${t.nombre} · ${t.activo ? "activo → se DESACTIVA" : "ya inactivo"}` : "no existe en esta base"}`);
  }
  const parecidos = tipos.filter((t) => t.activo && t.codigo !== CODIGO_TIPO_BONO && !viejos.includes(t) && /BONO|REDENCION/.test(normalizarTexto(t.nombre)));
  if (parecidos.length) console.log(`  OJO: otros tipos activos con «bono» en el nombre que NO se tocan: ${parecidos.map((t) => `${t.nombre} (${t.codigo})`).join(", ")}`);

  // Ventas con tipos viejos desde el día siguiente al corte del Excel (00:00 Bogotá = 05:00 UTC): no están en el Excel → el saldo quedaría de más.
  const despues = await prisma.ventaDetalle.groupBy({
    by: ["tipo_visitante_id"], _sum: { cantidad: true },
    where: { tipo_visitante_id: { in: viejos.map((t) => t.id) }, venta: { estado: "completada", creado_en: { gte: new Date(Date.parse(`${CORTE_EXCEL}T05:00:00Z`) + 86_400_000) } } },
  });
  const nDespues = despues.reduce((t, x) => t + (x._sum.cantidad ?? 0), 0);
  if (nDespues > 0) {
    console.log(`\n  ATENCIÓN: después del ${CORTE_EXCEL} la taquilla registró ${num(nDespues)} bonos con los tipos viejos (${despues.map((d) => `${viejos.find((t) => t.id === d.tipo_visitante_id)?.nombre}: ${d._sum.cantidad}`).join(", ")}).`);
    console.log("  No están en el Excel: esos bonos quedan como pendientes de más. Hay que descontarlos a mano del lote que corresponda.");
  }

  // ---------------------------------------------------------------- 7. Resumen de lo que se haría
  console.log("\nQUÉ SE HACE");
  console.log(`  Empresas a crear: ${empresas.filter((e) => clienteDe.get(e)?.crear).join(", ") || "ninguna"}`);
  console.log(`  Lotes nuevos: ${nuevos.length} (${num(nuevos.flatMap((l) => l.lineas).reduce((t, x) => t + x.saldo, 0))} bonos) · ya existían: ${existentes.length}${existentes.length ? " (" + existentes.map((x) => x.numero).join(", ") + ")" : ""}`);
  console.log(`  Sin cuenta por cobrar (ya están pagados). Observación: «${OBSERVACION}».`);
  console.log(`  Tipos a desactivar: ${viejos.filter((t) => t.activo).map((t) => t.nombre).join(", ") || "ninguno"}`);

  if (bloqueos.length) {
    console.log("\nNO SE PUEDE CARGAR hasta resolver:");
    for (const b of bloqueos) console.log("  ✗ " + b);
    if (CONFIRMAR) console.log("\nNo se guardó nada.");
    process.exitCode = 1;
    return;
  }
  if (!CONFIRMAR) { console.log("\nSimulación terminada. Para guardar: agrega --confirmar."); return; }

  // ---------------------------------------------------------------- 8. Guardar
  console.log("\nGUARDANDO…");
  for (const e of empresas) {
    const c = clienteDe.get(e)!;
    if (!c.crear) continue;
    const n = await prisma.clienteCredito.create({
      data: { nombre: e, tipo: tipoClienteSugerido(e), observaciones: `CREADA AL CARGAR EL SALDO DE BONOS ${ANIO} (EXCEL AL ${CORTE_EXCEL})`, creado_por: USUARIO },
    });
    await registrarAuditoria({ usuario_id: USUARIO, entidad: "cliente_credito", entidad_id: n.id, accion: "crear", datos_despues: { nombre: n.nombre, tipo: n.tipo, origen: "importar-bonos-2026" } });
    c.id = n.id;
    console.log(`  + empresa ${e}`);
  }

  const fallas: string[] = [];
  let cargados = 0, bonos = 0;
  for (const l of nuevos) {
    const r = await crearEntregaBono({
      clienteId: clienteDe.get(l.empresa)!.id!, lote: l.lote, fechaEntrega: l.fechaEntrega, vence: null, motivoVence: null,
      observaciones: OBSERVACION, generarCuentaCobrar: false,
      lineas: l.lineas.map((x) => ({ paqueteId: paqueteDe.get(x.paquete)!.id, cantidad: x.saldo, descripcion: x.descripcion })),
    }, USUARIO, hoy);
    if (r.ok) { cargados++; bonos += l.lineas.reduce((t, x) => t + x.saldo, 0); }
    else fallas.push(`Lote ${l.lote}: ${r.error}`);
  }
  console.log(`  Lotes cargados: ${cargados} (${num(bonos)} bonos). Ya existían y no se tocaron: ${existentes.length}.`);

  if (fallas.length) {
    console.log("  FALLARON (lo demás sí quedó; corrige y vuelve a correr, no duplica):");
    for (const f of fallas) console.log("    ✗ " + f);
    console.log("  Los tipos viejos NO se desactivaron porque la carga quedó incompleta.");
    process.exitCode = 1;
    return;
  }

  for (const t of viejos.filter((x) => x.activo)) {
    const u = await prisma.tipoVisitante.updateMany({ where: { id: t.id, activo: true }, data: { activo: false, actualizado_por: USUARIO } });
    if (u.count) {
      await registrarAuditoria({ usuario_id: USUARIO, entidad: "tipo_visitante", entidad_id: t.id, accion: "desactivar", datos_despues: { codigo: t.codigo, motivo: "Bonos 2026 cargados por lote: se redimen con «Redimir bono»" } });
      console.log(`  − tipo ${t.nombre} desactivado`);
    }
  }
  console.log("Listo.");
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
