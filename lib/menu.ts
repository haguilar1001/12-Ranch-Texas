import { tieneRol, puedeOperarGranja, puedeConducir } from "./auth/roles";
import type { SeccionMenu } from "./menu-activo";

export type { EnlaceMenu, GrupoMenu, SeccionMenu } from "./menu-activo";

// Menú lateral de la app. Una sola definición para escritorio y celular, y es también el
// catálogo de opciones que se marcan con chulo en cada PERFIL (Configuración → Perfiles).
//
// Orden pensado por el NEGOCIO: Inicio (tableros) → lo que entra (taquilla, ventas) → lo que sale
// (egresos) → cómo vamos (resultados) → la operación (equipos, granja, vehículos) → la gente
// (personal y control) → lo que se toca poco (parámetros del negocio y configuración del sistema).
// Cada enlace lleva el NIVEL mínimo que necesita (las páginas lo vuelven a exigir); una sección o
// grupo que queda vacío no se muestra.

/** Nivel mínimo para usar una opción: recibe el rol y dice si alcanza. */
export type Requisito = (rol: string) => boolean;
type Fila = [icono: string, label: string, href: string, desc: string, req: Requisito];
interface SeccionDef { id: string; icono: string; label: string; href?: string; grupos?: { titulo?: string; filas: Fila[] }[] }

function definicionMenu(): SeccionDef[] {
  const cajero: Requisito = (r) => tieneRol(r, "cajero");
  const control: Requisito = (r) => tieneRol(r, "control_acceso");
  const consulta: Requisito = (r) => tieneRol(r, "consulta");
  const supervisor: Requisito = (r) => tieneRol(r, "supervisor");
  const admin: Requisito = (r) => tieneRol(r, "administrador");
  const granja: Requisito = puedeOperarGranja;
  const chofer: Requisito = puedeConducir;
  const todos: Requisito = () => true;
  const consultaOGranja: Requisito = (r) => consulta(r) || granja(r);

  return [
    { id: "inicio", icono: "🏠", label: "Inicio", href: "/" },
    {
      id: "taquilla",
      icono: "🎟️",
      label: "Taquilla",
      grupos: [
        {
          titulo: "Venta",
          filas: [
            ["🎟️", "Taquilla", "/taquilla", "Vender manillas", cajero],
            ["💵", "Caja y turno", "/caja/turno", "Abrir, movimientos y cierre", cajero],
            ["🧾", "Corregir y reimprimir ventas", "/caja/ventas", "Buscar una venta ya hecha y arreglarla", cajero],
            ["🏷️", "Manillas", "/admin/manillas", "Buscar, reimprimir y anular", supervisor],
            ["📅", "Eventos del día", "/eventos", "Qué llega hoy, desde Cotizaciones", consulta],
          ],
        },
        {
          titulo: "Caja",
          filas: [
            ["🏛️", "Estado de las cajas", "/admin/cajas", "Cómo van las cajas ahora mismo", supervisor],
            ["📄", "Cierre del día", "/admin/reportes/cierre", "Informe para firmar e imprimir", supervisor],
            ["💰", "Cuadre diario", "/admin/cuadre", "Consolidado de todos los turnos", supervisor],
          ],
        },
        {
          titulo: "Accesos",
          filas: [
            ["🚪", "Escaneo de entrada", "/escaneo", "Control de acceso en puerta", control],
            ["🎢", "Fila de atracciones", "/escaneo/fila", "Llamar turnos y marcar atendidos", control],
            ["🎡", "Accesos y atracciones", "/admin/accesos", "Condiciones, fila y conteo del día", consulta],
          ],
        },
      ],
    },
    {
      id: "ventas",
      icono: "💵",
      label: "Ventas",
      grupos: [
        {
          filas: [
            ["📊", "Tablero de ventas", "/admin/dashboard", "Indicadores del día y del mes", consulta],
            ["📋", "Reporte de ventas", "/admin/reportes/ventas", "Por tipo, medio, día y hora", consulta],
            ["🧮", "Venta por producto y mes", "/admin/reportes/venta-productos", "Cada producto mes a mes, contra el año anterior", consulta],
            ["📈", "Comparativo año vs año", "/admin/reportes/comparativo", "Histórico + taquilla, mes a mes", consulta],
            ["🏪", "Ventas fuera de taquilla", "/admin/ventas-otras", "Arriendos, chucherías y otros ingresos", supervisor],
            ["🎁", "Cortesías", "/admin/reportes/cortesias", "Quién entró gratis y quién lo autorizó", supervisor],
            ["🗑️", "Ventas anuladas", "/admin/reportes/anulaciones", "Quién anuló, con qué motivo", supervisor],
          ],
        },
      ],
    },
    {
      id: "egresos",
      icono: "💸",
      label: "Egresos",
      grupos: [
        {
          filas: [
            ["⚡", "Gasto rápido de contado", "/admin/egresos/rapido", "Planilla para gastos pequeños pagados en efectivo", supervisor],
            ["💸", "Registrar egresos", "/admin/gastos", "Facturas y pagos por rubro, área y quién lo pidió", supervisor],
            ["📒", "Egresos del mes", "/admin/egresos", "Todo lo que salió: facturas y gastos pagados con la caja", consulta],
            ["🏧", "Egresos de caja", "/admin/egresos/caja", "Qué es cada salida de la caja: recaudo, gasto o devolución", supervisor],
            ["🧾", "Egresos vs presupuesto", "/admin/reportes/gastos", "Ejecutado contra lo presupuestado, por rubro", consulta],
            ["🎯", "Presupuesto de gastos", "/admin/presupuesto", "Cuentas, ejecución y equivalencias con el P&G", consulta],
          ],
        },
      ],
    },
    {
      id: "tesoreria",
      icono: "🏦",
      label: "Tesorería",
      grupos: [
        {
          filas: [
            ["💰", "Saldos y cuentas", "/admin/tesoreria", "Cuánta plata hay en caja general, bancos, Nequi y caja menor", supervisor],
            ["📥", "Recibir de la taquilla", "/admin/tesoreria/recibir", "Recaudos en efectivo y ventas con tarjeta o transferencia", supervisor],
            ["📒", "Movimientos y extractos", "/admin/tesoreria/movimientos", "Ingresos, egresos y traslados de cada cuenta", supervisor],
            ["🌊", "Flujo de caja", "/admin/tesoreria/flujo", "Lo que entró y salió por semana, y lo que viene", consulta],
          ],
        },
        {
          titulo: "Proveedores",
          filas: [
            ["🧾", "Cuentas por pagar", "/admin/cxp", "Facturas por pagar, abonos y pagos, por vencimiento", supervisor],
            ["📅", "Programación de pagos", "/admin/cxp/programacion", "Qué se paga cada día y si la cuenta alcanza", supervisor],
            ["🏛️", "Retenciones", "/admin/cxp/retenciones", "Retefuente y reteICA del mes para declarar", supervisor],
          ],
        },
        {
          titulo: "Clientes",
          filas: [
            ["📬", "Cuentas por cobrar", "/admin/cxc", "Quién nos debe, vencimientos, abonos y anticipos", supervisor],
            ["🏪", "Arriendos", "/admin/cxc/arriendos", "Contratos con cuota mensual", supervisor],
            ["🔎", "Ventas por revisar", "/admin/cxc/revisar", "Ventas en Daviplata que pueden ser a crédito", supervisor],
            ["🎫", "Bonos empresariales", "/admin/bonos", "Bonos prepagados a empresas: entregados, redimidos, vencidos y saldo", supervisor],
          ],
        },
      ],
    },
    {
      id: "resultados",
      icono: "📊",
      label: "Resultados",
      grupos: [
        {
          filas: [
            ["📑", "Estado de resultados", "/admin/resultados", "Calculado por la app: ventas − egresos, por Parque, Granja y Consolidado", consulta],
            ["🧾", "Estado de resultados contable", "/admin/reportes/estado-resultados", "El de contabilidad (PDF) contra el presupuesto", consulta],
            ["🩺", "Análisis financiero", "/admin/reportes/analisis-financiero", "Indicadores, equilibrio, comparativos y conclusiones", consulta],
            ["👥", "Nómina presupuestada", "/admin/nomina-presupuesto", "Empleados, salarios y costo empresa", admin],
          ],
        },
      ],
    },
    {
      id: "equipos",
      icono: "🔧",
      label: "Equipos",
      grupos: [
        {
          titulo: "Mantenimiento",
          filas: [
            ["🛠️", "Tablero de mantenimiento", "/admin/equipos/mantenimiento", "Fallas, preventivos, órdenes e indicadores", supervisor],
            ["🗓️", "Planes preventivos", "/admin/equipos/planes", "Qué se hace y cada cuánto", supervisor],
            ["⚠️", "Reportar falla", "/reportar-falla", "Un equipo no funciona bien", todos],
          ],
        },
        {
          titulo: "Inventario",
          filas: [
            ["📋", "Inventario", "/admin/equipos?tab=inventario", "Equipos, estado y ubicación", supervisor],
            ["📝", "Novedades", "/admin/equipos?tab=novedades", "Compras, bajas, traslados y ajustes", supervisor],
            ["🗂️", "Grupos", "/admin/equipos?tab=grupos", "Categorías de equipos", supervisor],
          ],
        },
      ],
    },
    {
      id: "animales",
      icono: "🐄",
      label: "Granja",
      grupos: [
        {
          filas: [
            ["📋", "Inventario", "/admin/animales?tab=inventario", "Censo por categoría y estado", granja],
            ["📝", "Novedades", "/admin/animales?tab=novedades", "Nacimientos, compras, muertes, ventas y ajustes", granja],
            ["📍", "Ubicación", "/admin/animales?tab=ubicacion", "Recintos y traslados", granja],
            ["🌾", "Alimentos", "/admin/animales?tab=alimentos", "Existencias y kardex", granja],
            ["📒", "Kardex de alimentos", "/admin/granja/kardex-alimentos", "Existencia inicial, entradas, salidas y final del mes", consultaOGranja],
            ["🛒", "Compras", "/admin/animales?tab=compras", "Compras de alimento", granja],
            ["🥕", "Dieta", "/admin/animales?tab=dieta", "Raciones por grupo", granja],
            ["📊", "Cuadro de dietas", "/admin/granja/dietas", "Dieta de cada animal en un cuadro: editar en lote con fecha de vigencia", consultaOGranja],
            ["📖", "Bitácora", "/admin/animales?tab=bitacora", "Registro de alimentación", granja],
            ["🧾", "Entrega al jornalero", "/admin/reportes/inventarios?r=entrega", "Hoja corta del día: alimento y cantidad, en PDF", consultaOGranja],
            ["🚚", "Despacho de alimentos del día", "/admin/reportes/inventarios?r=despacho", "Lo que sale de bodega para los jornaleros, por turno", consultaOGranja],
            ["⚖️", "Consumo diario por animal", "/admin/reportes/inventarios?r=diario", "Kilos, bultos y pesos por día y mes de cada alimento, con Excel", consultaOGranja],
          ],
        },
        {
          titulo: "Producción",
          filas: [
            ["🥚", "Producción y ventas", "/admin/granja/produccion", "Huevos, queso y suero: producción, ventas, donaciones y egresos", granja],
            ["🔎", "Trazabilidad", "/admin/granja/trazabilidad", "Día a día: producción, ventas, donaciones, consumo, faltantes y saldo", granja],
          ],
        },
        {
          titulo: "Sanidad e insumos",
          filas: [
            ["🩺", "Tratamientos", "/admin/granja/tratamientos", "Reporte médico: diagnóstico, medicamentos, fotos y seguimiento", granja],
            ["🧴", "Insumos y medicamentos", "/admin/granja/insumos", "Aseo, desinfección, venenos y medicamentos: existencias y kardex", granja],
            ["📒", "Kardex de insumos", "/admin/granja/kardex-insumos", "Existencia inicial, entradas, salidas y final del mes, con cada movimiento", consultaOGranja],
            ["🪰", "Fumigación", "/admin/granja/fumigacion", "Dónde, con qué producto, cuánto, quién y fotos", granja],
          ],
        },
        {
          titulo: "Equipos e informes",
          filas: [
            ["🐴", "Equipos de la granja", "/admin/equipos?tab=inventario&area=GRANJA,CABALLOS,VETERINARIA", "Sillas, frenos, herramientas y maquinaria de la granja, con su mantenimiento", supervisor],
            ["🍽️", "Costo de alimentación", "/admin/reportes/alimentacion", "Costo del mes por categoría", consulta],
            ["📦", "Inventarios para imprimir", "/admin/reportes/inventarios", "Animales, alimentos, dietas y equipos en PDF", consultaOGranja],
          ],
        },
      ],
    },
    {
      id: "vehiculos",
      icono: "🚚",
      label: "Vehículos",
      grupos: [
        {
          filas: [
            ["📝", "Solicitar vehículo", "/vehiculos/solicitar", "Registrar una solicitud a nombre de quien la pide", supervisor],
            ["✅", "Aprobar solicitudes", "/vehiculos/aprobar", "Asignar vehículo y chofer, o rechazar", supervisor],
            ["📅", "Calendario", "/vehiculos/calendario", "Solicitudes pendientes y aprobadas del mes", supervisor],
            ["🚗", "Mis viajes", "/vehiculos/mis-viajes", "Cerrar un viaje con el kilometraje", chofer],
            ["🚙", "Uso de vehículos", "/admin/reportes/vehiculos", "Quién pide más, quién maneja más", consulta],
          ],
        },
      ],
    },
    {
      id: "personal",
      icono: "👥",
      label: "Personal y control",
      grupos: [
        {
          filas: [
            ["👷", "Personal fijo", "/admin/personal", "Empleados, áreas y costo de nómina", supervisor],
            ["🙋", "Clientes", "/admin/clientes", "Editar o desactivar un perfil", supervisor],
            ["📈", "Uso de la app", "/admin/actividad", "Quién la usa más, cuántos días y para qué", admin],
            ["🧾", "Trazabilidad", "/admin/actividad/trazabilidad", "Qué se hizo, quién, cuándo y qué cambió", admin],
          ],
        },
        {
          titulo: "Extras",
          filas: [
            ["🗓️", "Jornadas del día", "/admin/personal/extras/jornadas", "Quién trabajó hoy y en qué cargo", supervisor],
            ["💵", "Semana de extras", "/admin/personal/extras", "Liquidar, pagar y archivos del banco y contabilidad", supervisor],
            ["🧑‍🔧", "Trabajadores extra", "/admin/personal/extras/trabajadores", "Cédula, banco y cuenta de cada persona", supervisor],
            ["⚙️", "Tarifas por cargo", "/admin/personal/extras/configuracion", "Tarifa ordinaria y de domingo/festivo", supervisor],
          ],
        },
        {
          titulo: "Jornales",
          filas: [
            ["🧰", "Semana de jornales", "/admin/personal/jornales", "Jornaleros por día: nombre, valor y qué hicieron (mantenimiento)", supervisor],
            ["🪪", "Jornaleros", "/admin/personal/jornales/jornaleros", "Cédula, banco y cuenta de cada jornalero", supervisor],
          ],
        },
      ],
    },
    {
      // Datos del NEGOCIO que se definen una vez y se tocan poco.
      id: "parametros",
      icono: "🗂️",
      label: "Parámetros",
      grupos: [
        {
          filas: [
            ["📚", "Catálogos", "/admin/catalogos", "Proveedores, materias primas, rubros, alimentos, grupos y áreas", supervisor],
            ["🎫", "Tarifas", "/admin/tarifas", "Tipos de visitante y precios", admin],
            ["🏛️", "Taquillas", "/admin/taquillas", "Nombre, ubicación y cuáles están activas", admin],
            ["💳", "Medios de pago", "/admin/medios-pago", "Efectivo, datáfono, Nequi… y en qué orden salen", admin],
            ["🤝", "Beneficiarios de caja", "/admin/beneficiarios", "A quién se le entrega plata en un egreso", supervisor],
            ["🚙", "Vehículos y solicitantes", "/admin/vehiculos", "Catálogo de vehículos y de quién puede pedirlos", admin],
          ],
        },
      ],
    },
    {
      // Lo del SISTEMA: quién entra, cargas de archivos e impresión.
      id: "configuracion",
      icono: "⚙️",
      label: "Configuración",
      grupos: [
        {
          filas: [
            ["👤", "Usuarios", "/admin/usuarios", "Crear, activar, asignar perfil y resetear clave", admin],
            ["🛡️", "Perfiles", "/admin/usuarios/perfiles", "Qué opciones del menú tiene cada perfil", admin],
            ["⬆️", "Subir archivos", "/admin/subir", "Cargar desde Excel: equipos, proveedores, materias primas, rubros, insumos…", supervisor],
            ["📤", "Archivos de contabilidad", "/admin/archivos", "Estados de resultados, venta por mes, histórico y presupuesto", admin],
            ["🖨️", "Diagnóstico de impresora", "/admin/impresora", "Probar la Zebra", supervisor],
          ],
        },
      ],
    },
  ];

}

/**
 * Menú de un usuario. Sin perfil (`opciones` null) manda el nivel, como siempre; con perfil, salen
 * solo las opciones marcadas con chulo (y que su nivel alcance).
 */
export function construirMenu(rol: string, opciones: string[] | null = null): SeccionMenu[] {
  const marcadas = opciones ? new Set(opciones) : null;
  return definicionMenu()
    .map((s) => ({
      id: s.id,
      icono: s.icono,
      label: s.label,
      href: s.href,
      grupos: s.grupos
        ?.map((g) => ({
          titulo: g.titulo,
          enlaces: g.filas.filter(([, , href, , req]) => req(rol) && (!marcadas || marcadas.has(href))).map(([icono, label, href, desc]) => ({ icono, label, href, desc })),
        }))
        .filter((g) => g.enlaces.length > 0),
    }))
    .filter((s) => s.href || (s.grupos && s.grupos.length > 0));
}

export interface OpcionCatalogo { icono: string; label: string; href: string; desc: string; req: Requisito }
export interface SeccionCatalogo { id: string; icono: string; label: string; grupos: { titulo?: string; opciones: OpcionCatalogo[] }[] }

/** Todas las opciones del menú (sin Inicio, que lo tiene todo el mundo), para marcarlas en un perfil. */
export function catalogoOpciones(): SeccionCatalogo[] {
  return definicionMenu()
    .filter((s) => s.grupos)
    .map((s) => ({
      id: s.id, icono: s.icono, label: s.label,
      grupos: s.grupos!.map((g) => ({ titulo: g.titulo, opciones: g.filas.map(([icono, label, href, desc, req]) => ({ icono, label, href, desc, req })) })),
    }));
}
