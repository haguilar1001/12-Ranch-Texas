"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { registrarVenta, corregirVenta, buscarClientePorCelular, type ClienteEncontrado, type ClienteSugerido } from "./actions";
import IconoTipo from "@/components/IconoTipo";
import type { EntradaVenta, ResultadoVenta } from "@/lib/ventas/tipos";
import { calcularTotales, validarVenta, type LineaVenta } from "@/lib/ventas/calculo";
import { esCelularColombiano, esEmailValido } from "@/lib/contacto";
import { formatearCOP, formatearMiles, parseCOP } from "@/lib/dinero/cop";
import { medioInicial, montoPrepagado } from "@/lib/caja/medios";
import { errorPrepagado, etiquetaBono, type BonoQrTiquete } from "@/lib/bonos/taquilla";
import EscanearBono from "./EscanearBono";
import RedimirBono, { type BonoTiquete } from "./RedimirBono";
import NombreComprador from "./NombreComprador";
import { campoAlElegir, type FichaCliente } from "@/lib/clientes/busqueda";

/** Prefijo de las líneas de bono en la vista previa del tiquete (no son tipos de la botonera). */
const PREFIJO_BONO = "bono:";

interface Tipo {
  id: string;
  nombre: string;
  codigo: string;
  requiere_pago: boolean;
  valor: number;
  /** Emoji o ruta de imagen; ver components/IconoTipo. */
  icono: string | null;
  requiere_carnet: boolean;
  /** Bono o compra web: hay que verificarlo en la aplicación de bonos antes de vender. */
  requiere_escaneo: boolean;
  /** Ya se pagó por banco o página web: se sugiere cobrarlo con el medio PREPAGADO. */
  es_prepagado: boolean;
  /** Solo estos tipos muestran el botón de descuento unitario (tarifas de evento/comercial). */
  permite_descuento: boolean;
}
interface Medio { id: string; nombre: string; codigo: string; es_efectivo: boolean }
interface Motivo { id: string; nombre: string }
interface Autorizador { id: string; nombre: string; cargo: string | null }

interface Cortesia {
  key: number;
  tipo_visitante_id: string;
  cantidad: number;
  tipo_linea: "invitacion" | "atencion" | "cortesia";
  motivo_cortesia_id: string;
  /** A nombre de quién entra. El motivo dice por qué; esto dice a quién. */
  beneficiario: string;
  autorizado_por: string;
}
interface FilaPago { key: number; medio_pago_id: string; monto: string }

/** Descuento aplicado a un tipo de visitante: cuánto se cobra por unidad, con motivo y quién autoriza. */
interface Descuento { valor: string; motivo: string; autoriza: string }

/** Si el servidor no contesta en este tiempo, se le avisa al cajero en vez de dejarlo esperando. */
const ESPERA_MAXIMA_MS = 20_000;

function nuevaClave(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Venta que se está corrigiendo: llega con sus líneas, pagos y comprador ya cargados. */
export interface VentaACorregir {
  id: string;
  numero: number;
  cajeroOriginal: string;
  lineas: {
    tipo_visitante_id: string;
    cantidad: number;
    tipo_linea: "pago" | "atencion" | "invitacion" | "cortesia";
    valor_lista: number;
    valor_cobrado: number;
    motivo_cortesia_id: string | null;
    beneficiario: string | null;
    escaneado: boolean;
    motivo_descuento: string | null;
    autorizado_por: string | null;
  }[];
  /** Bonos empresariales que redimió la venta original: se vuelven a redimir al guardar. */
  bonos: Omit<BonoTiquete, "key">[];
  /** Bonos que la original redimió escaneando el QR. */
  bonosQr: BonoQrTiquete[];
  pagos: { medio_pago_id: string; monto: number }[];
  comprador: { nombre: string; documento: string; celular: string; email: string };
  /** Solo si la venta quedó a nombre de una empresa. */
  empresa?: { razon_social: string; nit: string } | null;
}

export default function TaquillaClient({
  cajero, caja, tipos, medios, motivos, autorizadores, correccion, puedeCorregir = false, esFinde = false,
}: {
  cajero: string; caja: string; tipos: Tipo[]; medios: Medio[]; motivos: Motivo[];
  autorizadores: Autorizador[]; correccion?: VentaACorregir | null;
  /** Solo supervisor y administrador ven el atajo para arreglar una venta ya hecha. */
  puedeCorregir?: boolean;
  /** Hoy aplica el catálogo de fin de semana/festivo (si no, el de entre semana). */
  esFinde?: boolean;
}) {
  const [cant, setCant] = useState<Record<string, number>>(() => {
    const inicial: Record<string, number> = {};
    for (const l of correccion?.lineas ?? []) {
      if (l.tipo_linea === "pago") inicial[l.tipo_visitante_id] = (inicial[l.tipo_visitante_id] ?? 0) + l.cantidad;
    }
    return inicial;
  });
  const [descuentos, setDescuentos] = useState<Record<string, Descuento>>(() => {
    const inicial: Record<string, Descuento> = {};
    for (const l of correccion?.lineas ?? []) {
      if (l.tipo_linea !== "pago" || l.valor_cobrado >= l.valor_lista) continue;
      inicial[l.tipo_visitante_id] = {
        valor: String(l.valor_cobrado),
        motivo: l.motivo_descuento ?? "",
        autoriza: l.autorizado_por ?? "",
      };
    }
    return inicial;
  });
  // Qué bonos ya pasó el cajero por la aplicación de bonos. Se marca por TIPO, no por
  // línea: la pregunta que se hace el cajero es "¿ya escaneé los bonos de Coomeva?".
  const [escaneados, setEscaneados] = useState<Record<string, boolean>>(() => {
    const inicial: Record<string, boolean> = {};
    for (const l of correccion?.lineas ?? []) if (l.escaneado) inicial[l.tipo_visitante_id] = true;
    return inicial;
  });
  const [comprador, setComprador] = useState(
    correccion?.comprador ?? { nombre: "", documento: "", celular: "", email: "" },
  );
  // Solo se piden si la compra queda a nombre de una empresa (recibo de caja). Con el
  // toggle apagado no estorban en la venta normal de una familia.
  const [esEmpresa, setEsEmpresa] = useState(!!correccion?.empresa);
  const [empresa, setEmpresa] = useState(correccion?.empresa ?? { razon_social: "", nit: "" });
  // Cliente que ya conocemos por su celular: se SUGIERE, nunca se aplica solo (ver
  // Cliente en el schema). `celularBuscado` evita repetir la búsqueda en cada blur.
  const [sugerenciaCliente, setSugerenciaCliente] = useState<ClienteEncontrado | null>(null);
  const [celularBuscado, setCelularBuscado] = useState<string | null>(null);
  /** Última ficha que llenó el formulario: sus datos no se le pueden quedar a otra persona. */
  const fichaRef = useRef<FichaCliente | null>(null);
  async function alSalirDeCelular() {
    const limpio = comprador.celular.replace(/\D/g, "");
    if (limpio.length < 7 || limpio === celularBuscado) return;
    setCelularBuscado(limpio);
    const encontrado = await buscarClientePorCelular(limpio);
    // Si mientras esperaba la respuesta el cajero volvió a cambiar el celular, esta
    // respuesta ya no aplica a lo que hay escrito ahora.
    if (comprador.celular.replace(/\D/g, "") !== limpio) return;
    // Mientras tanto se eligió a esa persona en la lista de nombres: ya está confirmada.
    if (fichaRef.current?.celular === limpio) return;
    setSugerenciaCliente(encontrado);
  }
  /** Llena el comprador con la ficha que el cajero confirmó (lista de nombres o celular). */
  function aplicarCliente(ficha: FichaCliente & { nombre: string }) {
    // Si es otra persona que la anterior, lo que la anterior llenó no se arrastra.
    const previa = fichaRef.current?.celular === ficha.celular ? null : fichaRef.current;
    fichaRef.current = ficha;
    setComprador((c) => ({
      nombre: ficha.nombre,
      celular: ficha.celular,
      documento: campoAlElegir(c.documento, ficha.documento, previa?.documento),
      email: campoAlElegir(c.email, ficha.email, previa?.email),
    }));
    if (ficha.razon_social && ficha.nit) {
      setEsEmpresa(true);
      setEmpresa({ razon_social: ficha.razon_social, nit: ficha.nit });
    } else if (previa?.razon_social && empresa.razon_social === previa.razon_social && empresa.nit === previa.nit) {
      setEsEmpresa(hayCredito);
      setEmpresa({ razon_social: "", nit: "" });
    }
    setSugerenciaCliente(null);
  }
  function usarSugerencia() {
    if (!sugerenciaCliente) return;
    aplicarCliente({ ...sugerenciaCliente, celular: comprador.celular.replace(/\D/g, "") });
  }
  function elegirPorNombre(cliente: ClienteSugerido) {
    // Ese celular ya quedó confirmado: no se vuelve a preguntar al salir del campo.
    setCelularBuscado(cliente.celular);
    aplicarCliente(cliente);
  }
  const [cortesias, setCortesias] = useState<Cortesia[]>(() =>
    (correccion?.lineas ?? [])
      .filter((l) => l.tipo_linea !== "pago")
      .map((l, i) => ({
        key: -(i + 1),
        tipo_visitante_id: l.tipo_visitante_id,
        cantidad: l.cantidad,
        tipo_linea: l.tipo_linea as Cortesia["tipo_linea"],
        motivo_cortesia_id: l.motivo_cortesia_id ?? "",
        beneficiario: l.beneficiario ?? "",
        autorizado_por: l.autorizado_por ?? "",
      })),
  );
  const [motivoCorreccion, setMotivoCorreccion] = useState("");
  // Bonos empresariales del tiquete. Para cambiar la cantidad se quita y se vuelve a agregar.
  const [bonos, setBonos] = useState<BonoTiquete[]>(() => (correccion?.bonos ?? []).map((b, i) => ({ ...b, key: -(i + 1000) })));
  const [bonosQr, setBonosQr] = useState<BonoQrTiquete[]>(correccion?.bonosQr ?? []);
  /** Empresa que llenó el nombre del comprador al agregar el primer bono; null si no llenó nada. */
  const autoBonoRef = useRef<string | null>(null);
  function ponerEmpresaDelBono(nombre: string) {
    // Solo si el cajero no ha escrito nada: lo que él digitó manda.
    setComprador((c) => {
      if (c.nombre.trim() || c.celular.trim()) return c;
      autoBonoRef.current = nombre;
      return { ...c, nombre };
    });
  }
  /** Sin bonos, la empresa que se llenó sola no se queda en la venta de otra persona. */
  function soltarEmpresaDelBono(quedan: number) {
    const auto = autoBonoRef.current;
    if (quedan > 0 || !auto) return;
    autoBonoRef.current = null;
    setComprador((c) => (c.nombre === auto ? { ...c, nombre: "" } : c));
  }
  function agregarBonoQr(b: BonoQrTiquete) {
    setBonosQr((prev) => (prev.some((x) => x.id === b.id) ? prev : [...prev, b]));
    ponerEmpresaDelBono(b.cliente);
  }
  function quitarBonoQr(id: string) {
    const quedan = bonosQr.filter((x) => x.id !== id);
    setBonosQr(quedan);
    soltarEmpresaDelBono(quedan.length + bonos.length);
  }
  function quitarBono(key: number) {
    const quedan = bonos.filter((x) => x.key !== key);
    setBonos(quedan);
    soltarEmpresaDelBono(quedan.length + bonosQr.length);
  }
  const [pickerBono, setPickerBono] = useState(false);
  const [pagos, setPagos] = useState<FilaPago[]>(() =>
    correccion?.pagos.length
      ? correccion.pagos.map((p, i) => ({ key: -(i + 1), medio_pago_id: p.medio_pago_id, monto: String(p.monto) }))
      // Cada venta arranca en efectivo (ahí salen los billetes), aunque no sea el primero del orden.
      : [{ key: 1, medio_pago_id: medioInicial(medios)?.id ?? "", monto: "" }],
  );
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ultimaVenta, setUltimaVenta] = useState<{ id: string; numero: number } | null>(null);
  /** Comprobante de la venta que acaba de entrar: se queda en pantalla hasta que el cajero lo cierra. */
  const [confirmacion, setConfirmacion] = useState<
    { numero: number; ventaId: string; total: number; asistentes: number; manillas: number; comprador: string } | null
  >(null);
  /** Cuando el servidor no contesta (internet caído), se avisa fuerte y se puede reintentar. */
  const [sinRespuesta, setSinRespuesta] = useState(false);
  const router = useRouter();
  const keyRef = useRef(2);
  const nextKey = () => keyRef.current++;

  /**
   * Llave de ESTE intento de venta. Se mantiene igual mientras el cajero reintente,
   * para que el servidor reconozca el reintento y no cree la venta dos veces. Se
   * renueva cuando la venta queda registrada o cuando se limpia la pantalla.
   */
  const claveRef = useRef<string>(nuevaClave());

  const tipoPorId = useMemo(() => new Map(tipos.map((t) => [t.id, t])), [tipos]);

  // Construir el detalle (líneas) desde cantidades de pago + cortesías.
  const lineas: LineaVenta[] = useMemo(() => {
    const ls: LineaVenta[] = [];
    for (const t of tipos) {
      const c = cant[t.id] ?? 0;
      if (c <= 0) continue;
      const d = descuentos[t.id];
      // Sin descuento se cobra la tarifa; con descuento, lo que teclee el cajero (el servidor lo recorta).
      const cobrado = d ? Math.min(t.valor, Math.max(0, parseCOP(d.valor))) : t.valor;
      ls.push({
        tipo_visitante_id: t.id, codigo: t.codigo, cantidad: c,
        valor_lista: t.valor, valor_cobrado: cobrado, tipo_linea: "pago",
        motivo_descuento: d?.motivo || null,
        autorizado_por: d?.autoriza || null,
        escaneado: !!escaneados[t.id],
        permite_descuento: t.permite_descuento,
      });
    }
    for (const co of cortesias) {
      const t = tipoPorId.get(co.tipo_visitante_id);
      if (!t || co.cantidad <= 0) continue;
      ls.push({
        tipo_visitante_id: co.tipo_visitante_id, cantidad: co.cantidad, valor_lista: t.valor, valor_cobrado: 0,
        tipo_linea: co.tipo_linea, motivo_cortesia_id: co.motivo_cortesia_id || null,
        beneficiario: co.beneficiario || null, autorizado_por: co.autorizado_por || null,
        escaneado: !!escaneados[co.tipo_visitante_id],
      });
    }
    // Bonos: una línea por valor de parque (igual que las arma el servidor). Valen lo del bono.
    for (const b of bonos) {
      for (const p of b.partes) {
        ls.push({ tipo_visitante_id: `${PREFIJO_BONO}${b.key}`, cantidad: p.cantidad, valor_lista: p.valorParque, valor_cobrado: p.valorParque, tipo_linea: "pago" });
      }
    }
    const qrPorValor = new Map<number, number>();
    for (const b of bonosQr) qrPorValor.set(b.valorParque, (qrPorValor.get(b.valorParque) ?? 0) + 1);
    for (const [valor, cantidad] of qrPorValor) {
      ls.push({ tipo_visitante_id: `${PREFIJO_BONO}qr-${valor}`, cantidad, valor_lista: valor, valor_cobrado: valor, tipo_linea: "pago" });
    }
    return ls;
  }, [cant, descuentos, cortesias, tipos, tipoPorId, escaneados, bonos, bonosQr]);

  const totales = useMemo(() => calcularTotales(lineas), [lineas]);

  // Los bonos y la Página Web ya se pagaron antes (no entran hoy al cajón): la app
  // sugiere solo el medio PREPAGADO por ese valor, para que el cajero no tenga que
  // acordarse de cambiarlo a mano. Sigue siendo editable: si el cajero toca esa fila
  // (monto o medio) o la borra, se deja de tocar por el resto de este tiquete.
  const medioPrepagoId = useMemo(() => medios.find((m) => m.codigo === "prepagado")?.id ?? null, [medios]);

  // Venta a CRÉDITO: queda en cartera a nombre de una empresa, así que se prende sola la
  // casilla de empresa (razón social y NIT son obligatorios para venderle a crédito).
  const medioCreditoId = useMemo(() => medios.find((m) => m.codigo === "por_cobrar")?.id ?? null, [medios]);
  const hayCredito = !!medioCreditoId && pagos.some((p) => p.medio_pago_id === medioCreditoId);
  useEffect(() => {
    if (hayCredito) setEsEmpresa(true);
  }, [hayCredito]);
  const montoPrepagoSugerido = useMemo(() => {
    if (!medioPrepagoId) return 0;
    // Los bonos empresariales ya los pagó la empresa: también van a PREPAGADO.
    return montoPrepagado(lineas, (id) => id.startsWith(PREFIJO_BONO) || !!tipoPorId.get(id)?.es_prepagado);
  }, [lineas, tipoPorId, medioPrepagoId]);
  /** Último valor que ESTE efecto puso en la fila de prepago; sirve para notar si el cajero lo cambió. */
  const prepagoAutoValorRef = useRef<number | null>(null);
  /** Una vez el cajero toca (o quita) la fila de prepago, se deja de tocar en este tiquete. */
  const prepagoLiberadoRef = useRef(false);

  useEffect(() => {
    // OJO: lee `pagos` del cierre (valor ya confirmado del render), no un updater
    // funcional de setState — un updater con mutaciones de ref no es puro y React
    // lo invoca dos veces en Strict Mode, disparando la lógica de "liberado" sola.
    if (!medioPrepagoId || prepagoLiberadoRef.current) return;
    const i = pagos.findIndex((p) => p.medio_pago_id === medioPrepagoId);

    if (i < 0) {
      // Ya hubo una fila automática y ya no está: el cajero la cambió o la borró a mano.
      if (prepagoAutoValorRef.current !== null) {
        prepagoLiberadoRef.current = true;
        return;
      }
      if (montoPrepagoSugerido <= 0) return;
      prepagoAutoValorRef.current = montoPrepagoSugerido;
      const nueva = { key: nextKey(), medio_pago_id: medioPrepagoId, monto: String(montoPrepagoSugerido) };
      const esInicialVacia = pagos.length === 1 && parseCOP(pagos[0].monto) === 0 && pagos[0].medio_pago_id === (medioInicial(medios)?.id ?? "");
      setPagos(esInicialVacia ? [nueva] : [...pagos, nueva]);
      return;
    }

    const actual = parseCOP(pagos[i].monto);
    if (prepagoAutoValorRef.current !== null && actual !== prepagoAutoValorRef.current) {
      // El cajero le cambió el monto a mano: es suyo, no se lo pisamos más.
      prepagoLiberadoRef.current = true;
      return;
    }
    if (montoPrepagoSugerido <= 0) {
      prepagoAutoValorRef.current = null;
      const resto = pagos.filter((_, k) => k !== i);
      setPagos(resto.length > 0 ? resto : [{ key: nextKey(), medio_pago_id: medioInicial(medios)?.id ?? "", monto: "" }]);
      return;
    }
    if (actual === montoPrepagoSugerido) return;
    prepagoAutoValorRef.current = montoPrepagoSugerido;
    setPagos(pagos.map((p, k) => (k === i ? { ...p, monto: String(montoPrepagoSugerido) } : p)));
  }, [montoPrepagoSugerido, medioPrepagoId, medios, pagos]);

  const pagosLimpios = useMemo(
    () => pagos.filter((p) => parseCOP(p.monto) > 0).map((p) => ({ medio_pago_id: p.medio_pago_id, monto: parseCOP(p.monto) })),
    [pagos],
  );
  const totalPagado = pagosLimpios.reduce((a, p) => a + p.monto, 0);

  // El cajero escribe lo que le ENTREGAN. Si el efectivo se pasa del total, la diferencia
  // es el vuelto: sale de la caja otra vez, así que no se registra como pago. Lo que se
  // guarda es lo que QUEDA en el cajón, que es contra lo que cuadra el arqueo de la noche.
  const efectivoIds = useMemo(() => new Set(medios.filter((m) => m.es_efectivo).map((m) => m.id)), [medios]);
  const pagosAjustados = useMemo(() => {
    let porDevolver = Math.max(0, totalPagado - totales.total_cobrado);
    const ajustados = pagosLimpios.map((p) => ({ ...p }));
    // Se devuelve de las líneas de efectivo, de la última hacia atrás.
    for (let i = ajustados.length - 1; i >= 0 && porDevolver > 0; i--) {
      if (!efectivoIds.has(ajustados[i].medio_pago_id)) continue;
      const quita = Math.min(ajustados[i].monto, porDevolver);
      ajustados[i].monto -= quita;
      porDevolver -= quita;
    }
    return ajustados.filter((p) => p.monto > 0);
  }, [pagosLimpios, totalPagado, totales.total_cobrado, efectivoIds]);

  const totalEnCaja = pagosAjustados.reduce((a, p) => a + p.monto, 0);
  const vuelto = totalPagado - totalEnCaja;
  const faltante = totales.total_cobrado - totalEnCaja;
  /** Sobró plata que no es efectivo: una transferencia o un datáfono tiene que ir exacto. */
  const sobraElectronico = faltante < 0;

  const validacion = useMemo(() => validarVenta(lineas, pagosAjustados), [lineas, pagosAjustados]);

  // El nombre y el celular del comprador son obligatorios: sin eso no hay a quién
  // buscar si después toca corregir la venta o reponer una manilla. El celular tiene
  // que ser uno colombiano de verdad (10 dígitos, empieza por 3): así el cliente
  // maestro (buscarClientePorCelular) tiene una llave confiable.
  const faltaNombre = comprador.nombre.trim() === "";
  // Excepción: un tiquete de solo bonos va a nombre de la empresa y el celular es opcional (si se escribe, válido).
  const soloBonos = lineas.length > 0 && lineas.every((l) => l.tipo_visitante_id.startsWith(PREFIJO_BONO));
  const faltaCelular = !(soloBonos && comprador.celular.trim() === "") && !esCelularColombiano(comprador.celular);
  const emailInvalido = comprador.email.trim() !== "" && !esEmailValido(comprador.email);
  // Con el toggle de empresa prendido, los dos datos son obligatorios: una razón
  // social sin NIT (o al revés) no sirve para el recibo de caja.
  const faltaEmpresa = esEmpresa && (empresa.razon_social.trim() === "" || empresa.nit.trim() === "");
  const faltaComprador = faltaNombre || faltaCelular || emailInvalido || faltaEmpresa;

  // Una cortesía sin beneficiario no sirve de control: hay que saber quién entró gratis.
  const faltaBeneficiario = cortesias.some((c) => c.cantidad > 0 && !c.beneficiario.trim());

  // Los bonos y la compra por la web se verifican en la aplicación de bonos del PC antes
  // de entregar la manilla. Sin esa marca no se puede vender: un bono ya usado entraría
  // igual y el parque lo descubriría cuando Coomeva no lo pague.
  const enUso = useMemo(() => {
    const ids = new Set<string>();
    for (const [id, c] of Object.entries(cant)) if (c > 0) ids.add(id);
    for (const co of cortesias) if (co.cantidad > 0) ids.add(co.tipo_visitante_id);
    return ids;
  }, [cant, cortesias]);
  const porEscanear = useMemo(
    () => tipos.filter((t) => t.requiere_escaneo && enUso.has(t.id) && !escaneados[t.id]),
    [tipos, enUso, escaneados],
  );
  const faltaEscaneo = porEscanear.length > 0;

  // PREPAGADO solo cubre lo que ya venía pago (bonos y tipos prepagados); el servidor lo exige igual.
  const excesoPrepagado = useMemo(() => {
    if (!medioPrepagoId) return null;
    return errorPrepagado(pagosAjustados, medioPrepagoId, montoPrepagado(lineas, (id) => id.startsWith(PREFIJO_BONO) || !!tipoPorId.get(id)?.es_prepagado));
  }, [pagosAjustados, medioPrepagoId, lineas, tipoPorId]);

  const puedeVender =
    lineas.length > 0 && validacion.ok && !faltaComprador && !faltaBeneficiario && !faltaEscaneo && !excesoPrepagado && !enviando;

  function setCantidad(id: string, delta: number) {
    setCant((prev) => {
      const v = Math.max(0, (prev[id] ?? 0) + delta);
      return { ...prev, [id]: v };
    });
  }
  function setCantidadDirecta(id: string, valor: string) {
    const n = parseInt(valor.replace(/\D/g, ""), 10);
    setCant((prev) => ({ ...prev, [id]: Number.isNaN(n) ? 0 : n }));
  }

  function agregarCortesia() {
    setCortesias((prev) => [
      ...prev,
      { key: nextKey(), tipo_visitante_id: tipos[0]?.id ?? "", cantidad: 1, tipo_linea: "invitacion", motivo_cortesia_id: "", beneficiario: "", autorizado_por: "" },
    ]);
  }
  function actualizarCortesia(key: number, campo: keyof Cortesia, valor: string | number) {
    setCortesias((prev) => prev.map((c) => (c.key === key ? { ...c, [campo]: valor } : c)));
  }
  function quitarCortesia(key: number) {
    setCortesias((prev) => prev.filter((c) => c.key !== key));
  }

  const hayEfectivo = pagos.some((p) => efectivoIds.has(p.medio_pago_id));

  /**
   * Los botones de billete SUMAN sobre la línea de efectivo: el cajero va contando lo
   * que recibe tal cual se lo entregan (dos de veinte = dos toques en 20.000).
   * `monto` en null vuelve la línea a cero, para cuando se pasó contando.
   */
  function sumarEnEfectivo(monto: number | null) {
    setPagos((prev) => {
      const i = prev.findIndex((p) => efectivoIds.has(p.medio_pago_id));
      if (i < 0) return prev;
      return prev.map((p, k) =>
        k === i ? { ...p, monto: monto === null ? "" : String(parseCOP(p.monto) + monto) } : p,
      );
    });
  }

  function pagoExacto() {
    const efectivo = medioInicial(medios);
    setPagos([{ key: nextKey(), medio_pago_id: efectivo?.id ?? "", monto: String(totales.total_cobrado) }]);
  }
  function agregarPago() {
    setPagos((prev) => [...prev, { key: nextKey(), medio_pago_id: medios[0]?.id ?? "", monto: faltante > 0 ? String(faltante) : "" }]);
  }
  function actualizarPago(key: number, campo: "medio_pago_id" | "monto", valor: string) {
    setPagos((prev) => prev.map((p) => (p.key === key ? { ...p, [campo]: valor } : p)));
  }
  function quitarPago(key: number) {
    setPagos((prev) => (prev.length > 1 ? prev.filter((p) => p.key !== key) : prev));
  }

  function limpiar() {
    setCant({}); setCortesias([]); setDescuentos({}); setEscaneados({}); setBonos([]); setBonosQr([]);
    setComprador({ nombre: "", documento: "", celular: "", email: "" });
    setEsEmpresa(false); setEmpresa({ razon_social: "", nit: "" });
    setSugerenciaCliente(null); setCelularBuscado(null); fichaRef.current = null; autoBonoRef.current = null;
    setPagos([{ key: nextKey(), medio_pago_id: medioInicial(medios)?.id ?? "", monto: "" }]);
    // Nueva llave: lo que venga es una venta distinta, no un reintento de la anterior.
    claveRef.current = nuevaClave();
    setSinRespuesta(false);
    // Tiquete nuevo: el auto-relleno de PREPAGADO vuelve a ayudar desde cero.
    prepagoAutoValorRef.current = null;
    prepagoLiberadoRef.current = false;
  }

  function alternarDescuento(tipoId: string, valorLista: number) {
    setDescuentos((prev) => {
      if (prev[tipoId]) {
        const { [tipoId]: _quitado, ...resto } = prev;
        return resto;
      }
      return { ...prev, [tipoId]: { valor: String(valorLista), motivo: "", autoriza: "" } };
    });
  }
  function actualizarDescuento(tipoId: string, campo: keyof Descuento, valor: string) {
    setDescuentos((prev) => (prev[tipoId] ? { ...prev, [tipoId]: { ...prev[tipoId], [campo]: valor } } : prev));
  }

  async function vender() {
    setEnviando(true);
    setResultado(null);
    setSinRespuesta(false);
    const entrada: EntradaVenta = {
      clave_idempotencia: claveRef.current,
      // Las líneas de bono no viajan como líneas: el servidor las arma desde `bonos` con su precio.
      bonos: bonos.map((b) => ({ clienteId: b.clienteId, anio: b.anio, lote: b.lote, paqueteId: b.paqueteId, cantidad: b.cantidad })),
      bonos_qr: bonosQr.map((b) => b.payload),
      lineas: lineas.filter((l) => !l.tipo_visitante_id.startsWith(PREFIJO_BONO)).map((l) => ({
        tipo_visitante_id: l.tipo_visitante_id, cantidad: l.cantidad, tipo_linea: l.tipo_linea,
        motivo_cortesia_id: l.motivo_cortesia_id ?? null, beneficiario: l.beneficiario ?? null,
        escaneado: !!l.escaneado,
        autorizado_por: l.autorizado_por ?? null,
        // Solo se manda si de verdad se cobró menos que la tarifa.
        valor_cobrado: l.valor_cobrado < l.valor_lista ? l.valor_cobrado : null,
        motivo_descuento: l.motivo_descuento ?? null,
      })),
      // Lo que de verdad entra a la caja: el vuelto ya está descontado.
      pagos: pagosAjustados,
      comprador_nombre: comprador.nombre,
      comprador_documento: comprador.documento,
      comprador_celular: comprador.celular,
      comprador_email: comprador.email,
      comprador_razon_social: esEmpresa ? empresa.razon_social : undefined,
      comprador_nit: esEmpresa ? empresa.nit : undefined,
    };
    const asistentes = totales.cantidad_asistentes;
    // Los bebés entran en brazos: cuentan como asistentes pero no llevan manilla.
    const bebes = lineas
      .filter((l) => tipoPorId.get(l.tipo_visitante_id)?.codigo === "bebe")
      .reduce((a, l) => a + l.cantidad, 0);
    const manillas = asistentes - bebes;

    // Si el internet se cae, la petición se queda colgada y antes el botón se quedaba
    // en "Registrando…" para siempre: el cajero entregaba las manillas creyendo que la
    // venta entró. Ahora se le pone un tope de espera y se avisa.
    let r: ResultadoVenta;
    try {
      r = await Promise.race([
        correccion ? corregirVenta(correccion.id, entrada, motivoCorreccion) : registrarVenta(entrada),
        new Promise<never>((_, rechazar) => setTimeout(() => rechazar(new Error("sin respuesta")), ESPERA_MAXIMA_MS)),
      ]);
    } catch {
      setEnviando(false);
      setSinRespuesta(true);
      setUltimaVenta(null);
      return; // No se limpia nada: la venta queda armada para volver a intentarla.
    }

    setEnviando(false);
    if (r.ok) {
      const detalle = bebes > 0
        ? `${asistentes} asistentes · ${manillas} manillas (${bebes} bebé${bebes > 1 ? "s" : ""} sin manilla)`
        : `${manillas} manillas`;
      setResultado({
        ok: true,
        texto: r.repetida
          ? `Esta venta ya estaba registrada con el número #${r.numero_venta}: no se duplicó.`
          : correccion
            ? `Venta #${correccion.numero} corregida: queda anulada y la reemplaza la #${r.numero_venta} · ${detalle}.`
            : `Venta #${r.numero_venta} registrada · ${detalle}.`,
      });
      setUltimaVenta({ id: r.venta_id, numero: r.numero_venta });
      // Comprobante en pantalla: el cajero tiene que VER que la venta quedó, con su
      // consecutivo, antes de entregar las manillas.
      setConfirmacion({
        numero: r.numero_venta,
        ventaId: r.venta_id,
        total: totales.total_cobrado,
        asistentes,
        manillas,
        comprador: comprador.nombre.trim(),
      });
      limpiar();
      // Corrigiendo ya no hay nada que hacer en esta URL (la venta original quedó
      // anulada): se pasa a la venta nueva, que es la que hay que imprimir.
      if (correccion) router.replace(`/imprimir/venta/${r.venta_id}`);
    } else {
      setResultado({ ok: false, texto: r.error });
      setUltimaVenta(null);
    }
  }

  const exigenCarnet = tipos.some((t) => t.requiere_carnet);

  return (
    <main className="mx-auto max-w-7xl p-4">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-black text-ranch-marron">
          {correccion ? `Corregir venta #${correccion.numero}` : "Taquilla"}
        </h1>
        <div className="flex items-center gap-2">
          {/* Atajo para arreglar una venta ya hecha, sin salir a buscarla en el menú. */}
          {puedeCorregir && !correccion && (
            <a
              href="/caja/ventas"
              className="rounded-full border-2 border-ranch-dorado px-3 py-1 text-sm font-semibold text-ranch-marron hover:bg-ranch-dorado/10"
            >
              ✏️ Corregir una venta
            </a>
          )}
          <p className="rounded-full bg-white px-3 py-1 text-sm text-ranch-marron/70 ring-1 ring-ranch-marron/10">
            🏛️ {caja} · 👤 {cajero}
          </p>
          <p
            title="Los tipos que ves abajo son los de hoy: cambian solos según el día."
            className={`rounded-full px-3 py-1 text-sm font-semibold ring-1 ${
              esFinde ? "bg-ranch-dorado/15 text-ranch-marron ring-ranch-dorado/40" : "bg-white text-ranch-marron/70 ring-ranch-marron/10"
            }`}
          >
            {esFinde ? "🎉 Catálogo fin de semana/festivo" : "📅 Catálogo entre semana"}
          </p>
        </div>
      </header>

      {correccion && (
        <div className="mb-4 rounded-2xl border-2 border-ranch-dorado bg-ranch-dorado/10 p-3">
          <p className="text-sm font-semibold text-ranch-marron">
            ✏️ Estás corrigiendo la venta #{correccion.numero} de {correccion.cajeroOriginal}.
          </p>
          <p className="mb-2 text-xs text-ranch-marron/70">
            Al guardar, esa venta y sus manillas quedan anuladas y nacen unas nuevas con lo que dejes
            aquí. Las manillas que ya se imprimieron hay que recogerlas.
          </p>
          <input
            value={motivoCorreccion}
            onChange={(e) => setMotivoCorreccion(e.target.value)}
            placeholder="Motivo de la corrección (obligatorio)"
            className="w-full rounded-lg border border-ranch-marron/30 px-3 py-2 text-sm focus:border-ranch-dorado focus:outline-none"
          />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        {/* Panel izquierdo: comprador + tipos + cortesías */}
        <section className="space-y-4">
          {/* Comprador — a la izquierda, antes de contar entradas. */}
          <div className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-4 shadow-sm">
            <h2 className="mb-3 flex items-center gap-2 font-bold text-ranch-marron">
              🧾 Comprador
              <span className="text-xs font-normal text-ranch-marron/45">es quien paga y firma</span>
            </h2>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              <NombreComprador
                value={comprador.nombre}
                onChange={(nombre) => setComprador((c) => ({ ...c, nombre }))}
                onElegir={elegirPorNombre}
                className={`rounded-lg border px-3 py-2 text-sm focus:outline-none ${faltaNombre ? "border-red-400 bg-red-50/50 focus:border-red-500" : "border-ranch-marron/25 focus:border-ranch-dorado"}`}
              />
              <input
                value={comprador.celular}
                onChange={(e) => setComprador({ ...comprador, celular: e.target.value.replace(/\D/g, "").slice(0, 10) })}
                onBlur={alSalirDeCelular}
                placeholder={soloBonos ? "Celular (opcional con bonos)" : "Celular * (10 dígitos, empieza por 3)"}
                inputMode="tel"
                className={`rounded-lg border px-3 py-2 text-sm focus:outline-none ${faltaCelular ? "border-red-400 bg-red-50/50 focus:border-red-500" : "border-ranch-marron/25 focus:border-ranch-dorado"}`}
              />
              <input
                value={comprador.documento}
                onChange={(e) => setComprador({ ...comprador, documento: e.target.value })}
                placeholder="Documento"
                inputMode="numeric"
                className="rounded-lg border border-ranch-marron/25 px-3 py-2 text-sm focus:border-ranch-dorado focus:outline-none"
              />
              <input
                value={comprador.email}
                onChange={(e) => setComprador({ ...comprador, email: e.target.value })}
                placeholder="Correo electrónico"
                inputMode="email"
                type="email"
                className={`rounded-lg border px-3 py-2 text-sm focus:outline-none ${emailInvalido ? "border-red-400 bg-red-50/50 focus:border-red-500" : "border-ranch-marron/25 focus:border-ranch-dorado"}`}
              />
            </div>
            {sugerenciaCliente && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-ranch-dorado/50 bg-ranch-dorado/10 px-3 py-2 text-sm">
                <span>📱 Ese celular ya está a nombre de <strong>{sugerenciaCliente.nombre}</strong>. ¿Es la misma persona?</span>
                <button type="button" onClick={usarSugerencia} className="rounded bg-ranch-verde px-2 py-1 text-xs font-semibold text-white">
                  Sí, usar sus datos
                </button>
                <button type="button" onClick={() => setSugerenciaCliente(null)} className="rounded px-2 py-1 text-xs font-semibold text-ranch-marron/50 hover:bg-ranch-marron/10">
                  No, es otra persona
                </button>
              </div>
            )}
            <label className="mt-2 flex items-center gap-2 text-sm text-ranch-marron/70">
              <input
                type="checkbox"
                checked={esEmpresa}
                onChange={(e) => setEsEmpresa(e.target.checked)}
              />
              Es una compra a nombre de empresa (para el recibo de caja)
            </label>
            {esEmpresa && (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <input
                  value={empresa.razon_social}
                  onChange={(e) => setEmpresa({ ...empresa, razon_social: e.target.value })}
                  placeholder="Razón social *"
                  className={`rounded-lg border px-3 py-2 text-sm focus:outline-none ${empresa.razon_social.trim() === "" ? "border-red-400 bg-red-50/50 focus:border-red-500" : "border-ranch-marron/25 focus:border-ranch-dorado"}`}
                />
                <input
                  value={empresa.nit}
                  onChange={(e) => setEmpresa({ ...empresa, nit: e.target.value })}
                  placeholder="NIT *"
                  className={`rounded-lg border px-3 py-2 text-sm focus:outline-none ${empresa.nit.trim() === "" ? "border-red-400 bg-red-50/50 focus:border-red-500" : "border-ranch-marron/25 focus:border-ranch-dorado"}`}
                />
              </div>
            )}
            {faltaComprador && (
              <p className="mt-2 text-xs font-semibold text-red-600">
                {faltaNombre && "* Falta el nombre. "}
                {faltaCelular && "* El celular debe tener 10 dígitos y empezar por 3. "}
                {emailInvalido && "* El correo no es válido. "}
                {faltaEmpresa && "* Falta la razón social o el NIT de la empresa."}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {tipos.map((t) => {
              const c = cant[t.id] ?? 0;
              const d = descuentos[t.id];
              return (
                <div
                  key={t.id}
                  className={`relative flex flex-col rounded-2xl border-2 p-3 shadow-sm transition ${
                    // Fondo según el tipo de cliente: particular en blanco, convenio con
                    // carnet en azul. El borde dorado solo marca lo que ya se escogió.
                    t.requiere_carnet ? "bg-sky-50" : "bg-white"
                  } ${
                    c > 0
                      ? "border-ranch-dorado ring-2 ring-ranch-dorado/20"
                      : t.requiere_carnet
                        ? "border-sky-200 hover:border-sky-300 hover:shadow"
                        : "border-ranch-marron/15 hover:border-ranch-marron/30 hover:shadow"
                  }`}
                >
                  {c > 0 && (
                    <span className="absolute -right-2 -top-2 flex h-6 min-w-[1.5rem] items-center justify-center rounded-full bg-ranch-dorado px-1.5 text-xs font-black text-white shadow">
                      {c}
                    </span>
                  )}

                  <div className="mb-3 flex items-start gap-2">
                    <IconoTipo icono={t.icono} nombre={t.nombre} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold leading-tight text-ranch-marron">
                        {t.nombre}
                        {t.requiere_carnet && <sup className="ml-0.5 text-base font-black text-ranch-dorado">*</sup>}
                      </p>
                      <span
                        className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${
                          t.valor > 0 ? "bg-ranch-crema text-ranch-marron/75" : "bg-ranch-verde/15 text-ranch-verde"
                        }`}
                      >
                        {t.valor > 0 ? formatearCOP(t.valor) : "Gratis"}
                      </span>
                    </div>
                  </div>

                  <div className="mt-auto flex items-center gap-1.5">
                    <button
                      onClick={() => setCantidad(t.id, -1)}
                      aria-label={`Quitar un ${t.nombre}`}
                      className="h-10 w-10 shrink-0 rounded-xl bg-ranch-marron/10 text-xl font-bold text-ranch-marron hover:bg-ranch-marron/20 active:scale-95"
                    >−</button>
                    <input
                      value={c || ""}
                      onChange={(e) => setCantidadDirecta(t.id, e.target.value)}
                      inputMode="numeric"
                      placeholder="0"
                      aria-label={`Cantidad de ${t.nombre}`}
                      className="h-10 w-full min-w-0 rounded-xl border border-ranch-marron/20 text-center text-lg font-bold focus:border-ranch-dorado focus:outline-none"
                    />
                    <button
                      onClick={() => setCantidad(t.id, +1)}
                      aria-label={`Agregar un ${t.nombre}`}
                      className="h-10 w-10 shrink-0 rounded-xl bg-ranch-marron text-xl font-bold text-ranch-crema hover:bg-ranch-marron-oscuro active:scale-95"
                    >+</button>
                  </div>

                  {/* Bonos y web: el cajero confirma que ya lo pasó por la aplicación de bonos. */}
                  {t.requiere_escaneo && enUso.has(t.id) && (
                    <label
                      className={`mt-2 flex cursor-pointer items-center gap-2 rounded-lg border-2 px-2 py-1.5 text-xs font-semibold transition ${
                        escaneados[t.id]
                          ? "border-ranch-verde bg-ranch-verde/10 text-ranch-verde"
                          : "border-red-300 bg-red-50 text-red-700"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={!!escaneados[t.id]}
                        onChange={(e) => setEscaneados((prev) => ({ ...prev, [t.id]: e.target.checked }))}
                        className="h-4 w-4 shrink-0 accent-ranch-verde"
                      />
                      {escaneados[t.id] ? "Escaneado ✓" : "Escanear el bono"}
                    </label>
                  )}

                  {/* Descuento: solo tiene sentido si el tipo cobra, hay unidades, y el tipo lo admite. */}
                  {t.requiere_pago && t.valor > 0 && c > 0 && t.permite_descuento && (
                    <div className="mt-2 border-t border-ranch-marron/10 pt-2">
                      <button
                        onClick={() => alternarDescuento(t.id, t.valor)}
                        className={`text-xs font-semibold ${d ? "text-red-600" : "text-ranch-marron/60 hover:text-ranch-marron"}`}
                      >
                        {d ? "✕ Quitar descuento" : "% Aplicar descuento"}
                      </button>
                      {d && (
                        <div className="mt-2 space-y-1">
                          <input
                            value={d.valor ? formatearMiles(parseCOP(d.valor)) : ""}
                            onChange={(e) => actualizarDescuento(t.id, "valor", e.target.value)}
                            inputMode="numeric"
                            placeholder="Cobrar c/u"
                            className="w-full rounded border border-ranch-marron/25 px-2 py-1 text-right text-sm"
                          />
                          <input
                            value={d.motivo}
                            onChange={(e) => actualizarDescuento(t.id, "motivo", e.target.value)}
                            placeholder="Motivo (obligatorio)"
                            className="w-full rounded border border-ranch-marron/25 px-2 py-1 text-xs"
                          />
                          <select
                            value={d.autoriza}
                            onChange={(e) => actualizarDescuento(t.id, "autoriza", e.target.value)}
                            className="w-full rounded border border-ranch-marron/25 px-2 py-1 text-xs"
                          >
                            <option value="">Autoriza…</option>
                            {autorizadores.map((a) => <option key={a.id} value={a.id}>{a.nombre}{a.cargo ? ` · ${a.cargo}` : ""}</option>)}
                          </select>
                          <p className="text-[11px] text-ranch-marron/50">
                            Descuento {formatearCOP(Math.max(0, t.valor - Math.min(t.valor, parseCOP(d.valor))))} c/u
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Qué significa cada color de tarjeta, a la vista del cajero. */}
          {exigenCarnet && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-ranch-marron/10 bg-white/70 px-3 py-2 text-sm">
              <span className="flex items-center gap-2">
                <span className="h-4 w-6 shrink-0 rounded border-2 border-ranch-marron/20 bg-white" />
                <span className="text-ranch-marron/75">Cliente particular</span>
              </span>
              <span className="flex items-center gap-2">
                <span className="h-4 w-6 shrink-0 rounded border-2 border-sky-200 bg-sky-50" />
                <span className="font-semibold text-ranch-marron">
                  <span className="text-ranch-dorado">*</span> Debe presentar carnet
                </span>
              </span>
            </div>
          )}

          {/* Bonos empresariales: se redimen por empresa + lote; cada bono es una manilla. */}
          <div className="rounded-2xl border-2 border-ranch-dorado/40 bg-white p-3 shadow-sm">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-ranch-marron">🎟️ Bonos empresariales</h2>
              <button
                onClick={() => setPickerBono(true)}
                className="min-h-[3rem] rounded-xl bg-ranch-dorado px-5 py-2 text-base font-bold text-white hover:opacity-90 active:scale-95"
              >
                + Bono sin QR
              </button>
            </div>
            <EscanearBono enTiquete={bonosQr} corrigeVentaId={correccion?.id ?? null} onLeido={agregarBonoQr} />
            {bonos.length === 0 && bonosQr.length === 0 && (
              <p className="text-sm text-ranch-marron/50">Sin bonos. Escanea el QR; si el bono no trae QR, usa «Bono sin QR» y escoge la empresa y el lote impreso. Se necesita internet.</p>
            )}
            <div className="space-y-2">
              {bonosQr.map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-2 rounded-lg bg-ranch-crema/40 px-3 py-2">
                  <span className="text-sm font-semibold text-ranch-marron">QR {b.codigo} · {b.cliente} · {b.paquete}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-bold">{formatearCOP(b.valorParque)}</span>
                    <button
                      onClick={() => quitarBonoQr(b.id)}
                      className="h-10 rounded-lg bg-red-100 px-3 text-sm font-semibold text-red-700 hover:bg-red-200"
                    >Quitar</button>
                  </span>
                </div>
              ))}
              {bonos.map((b) => (
                <div key={b.key} className="flex items-center justify-between gap-2 rounded-lg bg-ranch-crema/40 px-3 py-2">
                  <span className="text-sm font-semibold text-ranch-marron">{etiquetaBono(b)}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-bold">{formatearCOP(b.partes.reduce((t, p) => t + p.valorParque * p.cantidad, 0))}</span>
                    <button
                      onClick={() => quitarBono(b.key)}
                      className="h-10 rounded-lg bg-red-100 px-3 text-sm font-semibold text-red-700 hover:bg-red-200"
                    >Quitar</button>
                  </span>
                </div>
              ))}
            </div>
          </div>
          {pickerBono && (
            <RedimirBono
              enTiquete={bonos}
              corrigeVentaId={correccion?.id ?? null}
              onCerrar={() => setPickerBono(false)}
              onAgregar={(b) => { setBonos((prev) => [...prev, { ...b, key: nextKey() }]); ponerEmpresaDelBono(b.cliente); setPickerBono(false); }}
            />
          )}

          {/* Cortesías */}
          <div className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-3 shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-bold text-ranch-marron">Cortesías (atención / invitación / cortesía)</h2>
              <button onClick={agregarCortesia} className="rounded-lg bg-ranch-verde px-3 py-1 text-sm font-semibold text-white hover:opacity-90">+ Agregar</button>
            </div>
            {cortesias.length === 0 && <p className="text-sm text-ranch-marron/50">Sin cortesías. Requieren beneficiario, motivo y autorización.</p>}
            {faltaBeneficiario && <p className="mb-2 text-xs font-semibold text-red-600">* Falta el nombre del beneficiario: a nombre de quién entra la cortesía.</p>}
            <div className="space-y-2">
              {cortesias.map((co) => (
                <div key={co.key} className="grid grid-cols-2 gap-2 rounded-lg bg-ranch-crema/40 p-2 sm:grid-cols-7">
                  <select value={co.tipo_linea} onChange={(e) => actualizarCortesia(co.key, "tipo_linea", e.target.value)} className="rounded border px-2 py-1 text-sm">
                    <option value="invitacion">Invitación</option>
                    <option value="atencion">Atención</option>
                    <option value="cortesia">Cortesía</option>
                  </select>
                  <select value={co.tipo_visitante_id} onChange={(e) => actualizarCortesia(co.key, "tipo_visitante_id", e.target.value)} className="rounded border px-2 py-1 text-sm">
                    {tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                  </select>
                  <input value={co.cantidad} onChange={(e) => actualizarCortesia(co.key, "cantidad", parseInt(e.target.value.replace(/\D/g, ""), 10) || 0)} inputMode="numeric" className="rounded border px-2 py-1 text-center text-sm" />
                  <select value={co.motivo_cortesia_id} onChange={(e) => actualizarCortesia(co.key, "motivo_cortesia_id", e.target.value)} className="rounded border px-2 py-1 text-sm">
                    <option value="">Motivo…</option>
                    {motivos.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                  </select>
                  {/* A nombre de quién entra. El motivo dice POR QUÉ; esto dice A QUIÉN. */}
                  <input
                    value={co.beneficiario}
                    onChange={(e) => actualizarCortesia(co.key, "beneficiario", e.target.value)}
                    placeholder="Beneficiario *"
                    className={`rounded border px-2 py-1 text-sm ${co.beneficiario.trim() ? "" : "border-red-400 bg-red-50/50"}`}
                  />
                  <select value={co.autorizado_por} onChange={(e) => actualizarCortesia(co.key, "autorizado_por", e.target.value)} className="rounded border px-2 py-1 text-sm">
                    <option value="">Autoriza…</option>
                    {autorizadores.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                  </select>
                  <button onClick={() => quitarCortesia(co.key)} className="rounded bg-red-100 px-2 py-1 text-sm text-red-700 hover:bg-red-200">Quitar</button>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Panel derecho: totales + pagos */}
        <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-2xl border-4 border-ranch-marron bg-white p-4 shadow-sm">
            <div className="flex justify-between text-sm text-ranch-marron/70"><span>Asistentes</span><span>{totales.cantidad_asistentes}</span></div>
            <div className="flex justify-between text-sm text-ranch-marron/70"><span>Valor lista</span><span>{formatearCOP(totales.total_lista)}</span></div>
            {totales.total_descuento > 0 && (
              <div className="flex justify-between text-sm text-ranch-marron/70"><span>Cortesías / descuento</span><span>−{formatearCOP(totales.total_descuento)}</span></div>
            )}
            <div className="mt-2 flex items-end justify-between border-t border-ranch-marron/15 pt-2">
              <span className="font-semibold text-ranch-marron">A cobrar</span>
              <span className="text-2xl font-black text-ranch-marron">{formatearCOP(totales.total_cobrado)}</span>
            </div>
          </div>

          {/* Pagos */}
          <div className="rounded-2xl border-2 border-ranch-marron/15 bg-white p-3 shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-bold text-ranch-marron">Pago</h2>
              <div className="flex gap-2">
                <button onClick={pagoExacto} className="rounded bg-ranch-verde px-2 py-1 text-xs font-semibold text-white">Efectivo exacto</button>
                <button onClick={agregarPago} className="rounded bg-ranch-marron/10 px-2 py-1 text-xs font-semibold text-ranch-marron">+ Medio</button>
              </div>
            </div>
            <div className="space-y-2">
              {pagos.map((p) => (
                <div key={p.key} className="flex gap-2">
                  <select value={p.medio_pago_id} onChange={(e) => actualizarPago(p.key, "medio_pago_id", e.target.value)} className="w-1/2 rounded border px-2 py-1 text-sm">
                    {medios.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                  </select>
                  <input
                    value={p.monto ? formatearMiles(parseCOP(p.monto)) : ""}
                    onChange={(e) => actualizarPago(p.key, "monto", e.target.value)}
                    inputMode="numeric" placeholder="0"
                    className="w-1/2 rounded border px-2 py-1 text-right text-sm"
                  />
                  {pagos.length > 1 && <button onClick={() => quitarPago(p.key)} className="px-1 text-red-600">✕</button>}
                </div>
              ))}
            </div>
            {medioPrepagoId && pagos.some((p) => p.medio_pago_id === medioPrepagoId) && (
              <p className="mt-1 text-xs text-ranch-marron/50">
                PREPAGADO se agregó solo por los bonos (empresariales o de convenio) / Página Web de este tiquete — no pide efectivo. Si no aplica, cámbialo.
              </p>
            )}
            {/* Los billetes que circulan: se va sumando uno por cada uno que recibe. */}
            {hayEfectivo && (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {[10000, 20000, 50000, 100000].map((b) => (
                  <button
                    key={b}
                    onClick={() => sumarEnEfectivo(b)}
                    title={`Sumar un billete de ${formatearCOP(b)}`}
                    className="rounded bg-ranch-marron/10 px-2 py-1 text-xs font-semibold text-ranch-marron hover:bg-ranch-marron/20 active:scale-95"
                  >
                    +{formatearMiles(b)}
                  </button>
                ))}
                <button
                  onClick={() => sumarEnEfectivo(null)}
                  title="Volver el efectivo a cero"
                  className="rounded px-2 py-1 text-xs font-semibold text-ranch-marron/50 hover:bg-red-50 hover:text-red-600"
                >
                  ↺
                </button>
              </div>
            )}

            <div className="mt-2 flex justify-between text-sm text-ranch-marron/70">
              <span>Entregan {formatearCOP(totalPagado)}</span>
              {faltante > 0 ? (
                <span>Falta {formatearCOP(faltante)}</span>
              ) : sobraElectronico ? (
                <span className="text-amber-700">Sobra {formatearCOP(-faltante)}</span>
              ) : (
                <span className="text-ranch-verde">Cuadra ✓</span>
              )}
            </div>

            {/* El vuelto es la plata que vuelve a salir: no se registra como pago. */}
            {vuelto > 0 && (
              <div className="mt-2 rounded-lg bg-ranch-verde/10 px-3 py-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-ranch-marron">Vuelto a entregar</span>
                  <span className="text-2xl font-black text-ranch-verde">{formatearCOP(vuelto)}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-ranch-marron/55">
                  Entra a la caja {formatearCOP(totalEnCaja)}.
                </p>
              </div>
            )}

            {sobraElectronico && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Sobran {formatearCOP(-faltante)} que no son efectivo: un datáfono o una transferencia
                tienen que ir por el valor exacto, porque de ahí no se devuelve vuelto.
              </p>
            )}
          </div>

          {/* El internet se cayó a mitad del registro: hay que decirlo fuerte, porque el
              cajero está a punto de entregar manillas de una venta que puede no existir. */}
          {sinRespuesta && (
            <div className="rounded-xl border-4 border-red-600 bg-red-50 p-3">
              <p className="font-black text-red-700">⚠ NO SE PUDO CONFIRMAR LA VENTA</p>
              <p className="mt-1 text-sm text-red-800">
                El servidor no contestó: seguramente se cayó el internet. <strong>No entregues las manillas todavía.</strong>
              </p>
              <p className="mt-1 text-sm text-red-800">
                Revisa la conexión y vuelve a darle <strong>Registrar venta</strong>. La venta quedó armada tal como
                estaba y la app no la va a duplicar: si el primer intento sí había entrado, te lo dice y te da su número.
              </p>
            </div>
          )}

          {/* Comprobante de la venta que acabó de entrar. Se queda hasta que el cajero
              lo cierra: es la prueba de que quedó registrada, con su consecutivo. */}
          {confirmacion && (
            <div className="rounded-2xl border-4 border-ranch-verde bg-white p-4 text-center shadow">
              <p className="text-sm font-bold uppercase tracking-wide text-ranch-verde">✓ Venta registrada</p>
              <p className="my-1 text-5xl font-black leading-none text-ranch-marron">#{confirmacion.numero}</p>
              <p className="text-xs uppercase tracking-wide text-ranch-marron/50">Consecutivo</p>

              <div className="mt-3 space-y-0.5 border-t border-ranch-marron/10 pt-3 text-sm text-ranch-marron/80">
                <p className="text-lg font-black text-ranch-marron">{formatearCOP(confirmacion.total)}</p>
                <p>
                  {confirmacion.asistentes} asistente{confirmacion.asistentes === 1 ? "" : "s"} ·{" "}
                  {confirmacion.manillas} manilla{confirmacion.manillas === 1 ? "" : "s"}
                </p>
                {/* En mayúsculas, igual que quedó guardado. */}
                {confirmacion.comprador && <p className="uppercase text-ranch-marron/60">{confirmacion.comprador}</p>}
              </div>

              <a
                href={`/imprimir/venta/${confirmacion.ventaId}`}
                className="mt-3 block rounded-lg bg-ranch-dorado px-4 py-3 font-semibold text-white hover:opacity-90"
              >
                🖨️ Imprimir manillas
              </a>
              <a
                href={`/imprimir/venta/${confirmacion.ventaId}/recibo`}
                target="_blank"
                className="mt-2 block rounded-lg border border-ranch-marron/25 px-4 py-2 text-sm font-semibold text-ranch-marron hover:bg-ranch-crema/60"
              >
                🧾 Imprimir recibo
              </a>
              <button
                onClick={() => { setConfirmacion(null); setResultado(null); }}
                className="mt-2 w-full rounded-lg border border-ranch-marron/25 px-4 py-2 text-sm font-semibold text-ranch-marron hover:bg-ranch-crema/60"
              >
                Entendido, siguiente venta
              </button>
            </div>
          )}

          {resultado && !confirmacion && (
            <p className={`rounded-lg px-3 py-2 text-sm ${resultado.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{resultado.texto}</p>
          )}
          {ultimaVenta && !confirmacion && (
            <>
              <a
                href={`/imprimir/venta/${ultimaVenta.id}`}
                className="block rounded-lg bg-ranch-dorado px-4 py-3 text-center font-semibold text-white hover:opacity-90"
              >
                🖨️ Imprimir manillas (Venta #{ultimaVenta.numero})
              </a>
              <a
                href={`/imprimir/venta/${ultimaVenta.id}/recibo`}
                target="_blank"
                className="block rounded-lg border border-ranch-marron/25 px-4 py-2 text-center text-sm font-semibold text-ranch-marron hover:bg-ranch-crema/60"
              >
                🧾 Imprimir recibo (Venta #{ultimaVenta.numero})
              </a>
            </>
          )}
          {!validacion.ok && lineas.length > 0 && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{validacion.errores[0]}</p>
          )}
          {excesoPrepagado && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{excesoPrepagado}</p>
          )}
          {faltaEscaneo && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              Falta escanear en la aplicación de bonos: {porEscanear.map((t) => t.nombre).join(", ")}. Marca el
              cuadrito de la tarjeta cuando lo hayas verificado.
            </p>
          )}

          {lineas.length > 0 && (faltaComprador || faltaBeneficiario) && (
            <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
              Para registrar falta: {[
                faltaNombre && "el nombre del comprador",
                faltaCelular && "el celular del comprador (10 dígitos, empieza por 3)",
                emailInvalido && "corregir el correo del comprador",
                faltaEmpresa && "la razón social o el NIT de la empresa",
                faltaBeneficiario && "el beneficiario de la cortesía",
              ].filter(Boolean).join(", ")}.
            </p>
          )}

          <button
            onClick={vender}
            disabled={!puedeVender}
            className={`w-full rounded-xl px-4 py-4 text-lg font-bold text-ranch-crema disabled:opacity-40 ${
              sinRespuesta ? "bg-red-600 hover:bg-red-700" : "bg-ranch-marron hover:bg-ranch-marron-oscuro"
            }`}
          >
            {enviando
              ? correccion ? "Corrigiendo…" : "Registrando…"
              : sinRespuesta ? "Volver a intentar" : correccion ? "Guardar corrección" : "Registrar venta"}
          </button>
          {correccion ? (
            <a href="/caja/ventas" className="block w-full rounded-lg border border-ranch-marron/20 px-4 py-2 text-center text-sm text-ranch-marron/70 hover:bg-white">
              Cancelar y volver a las ventas
            </a>
          ) : (
            <button onClick={limpiar} className="w-full rounded-lg border border-ranch-marron/20 px-4 py-2 text-sm text-ranch-marron/70 hover:bg-white">Limpiar</button>
          )}
        </aside>
      </div>
    </main>
  );
}
