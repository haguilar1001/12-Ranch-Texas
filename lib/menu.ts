import { tieneRol, puedeOperarGranja, puedeConducir } from "./auth/sesion";
import type { SeccionMenu } from "./menu-activo";

export type { EnlaceMenu, GrupoMenu, SeccionMenu } from "./menu-activo";

// Menú lateral de la app. Una sola definición para escritorio y celular.
//
// Orden pensado por el NEGOCIO: Inicio (tableros) → lo que entra (taquilla, ventas) → lo que sale
// (egresos) → cómo vamos (resultados) → la operación (equipos, granja, vehículos) → la gente
// (personal y control) → lo que se toca poco (parámetros del negocio y configuración del sistema).
// Cada enlace lleva su permiso; una sección o grupo que queda vacío no se muestra.

type Fila = [icono: string, label: string, href: string, desc: string, ver: boolean];

export function construirMenu(rol: string): SeccionMenu[] {
  const cajero = tieneRol(rol, "cajero");
  const control = tieneRol(rol, "control_acceso");
  const consulta = tieneRol(rol, "consulta");
  const supervisor = tieneRol(rol, "supervisor");
  const admin = tieneRol(rol, "administrador");
  const granja = puedeOperarGranja(rol);
  const chofer = puedeConducir(rol);

  const definicion: { id: string; icono: string; label: string; href?: string; grupos?: { titulo?: string; filas: Fila[] }[] }[] = [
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
            ["⚠️", "Reportar falla", "/reportar-falla", "Un equipo no funciona bien", true],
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
            ["🛒", "Compras", "/admin/animales?tab=compras", "Compras de alimento", granja],
            ["🥕", "Dieta", "/admin/animales?tab=dieta", "Raciones por grupo", granja],
            ["📖", "Bitácora", "/admin/animales?tab=bitacora", "Registro de alimentación", granja],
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
            ["🪰", "Fumigación", "/admin/granja/fumigacion", "Dónde, con qué producto, cuánto, quién y fotos", granja],
          ],
        },
        {
          titulo: "Equipos e informes",
          filas: [
            ["🐴", "Equipos de la granja", "/admin/equipos?tab=inventario&area=GRANJA,CABALLOS,VETERINARIA", "Sillas, frenos, herramientas y maquinaria de la granja, con su mantenimiento", supervisor],
            ["🍽️", "Costo de alimentación", "/admin/reportes/alimentacion", "Costo del mes por categoría", consulta],
            ["📦", "Inventarios para imprimir", "/admin/reportes/inventarios", "Animales, alimentos, dietas y equipos en PDF", consulta || granja],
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
            ["👤", "Usuarios y perfiles", "/admin/usuarios", "Crear, activar y resetear clave", admin],
            ["⬆️", "Subir archivos", "/admin/subir", "Cargar desde Excel: equipos, proveedores, materias primas, rubros, insumos…", supervisor],
            ["📤", "Archivos de contabilidad", "/admin/archivos", "Estados de resultados, venta por mes, histórico y presupuesto", admin],
            ["🖨️", "Diagnóstico de impresora", "/admin/impresora", "Probar la Zebra", supervisor],
          ],
        },
      ],
    },
  ];

  return definicion
    .map((s) => ({
      id: s.id,
      icono: s.icono,
      label: s.label,
      href: s.href,
      grupos: s.grupos
        ?.map((g) => ({
          titulo: g.titulo,
          enlaces: g.filas.filter(([, , , , ver]) => ver).map(([icono, label, href, desc]) => ({ icono, label, href, desc })),
        }))
        .filter((g) => g.enlaces.length > 0),
    }))
    .filter((s) => s.href || (s.grupos && s.grupos.length > 0));
}
