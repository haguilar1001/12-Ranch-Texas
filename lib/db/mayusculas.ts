// Todo el texto que escribe una persona se guarda en MAYÚSCULAS, para que los
// listados, los informes y las manillas se vean uniformes sin depender de cómo
// teclee cada cajero ("maria jose" / "María José" / "MARIA JOSE").
//
// Se hace en UN solo punto (la extensión del cliente Prisma, ver lib/db.ts) y por
// LISTA EXPLÍCITA de campos, no sobre todo lo que sea texto. Pasar todo a mayúsculas
// a ciegas rompería la app: los `codigo` de tipo de visitante son claves que el
// código compara ("bebe"), `firma_hmac` es la firma del QR de la manilla, `payload`
// es el ZPL que va a la Zebra, los `*_id` son UUID de llaves foráneas, `hash_password`
// es el hash de la clave y `firma_imagen` es el PNG de la firma en base64.
//
// TAMPOCO se tocan, a propósito:
//   · correos y usuarios de login — el correo en mayúsculas es mala práctica y el
//     usuario rompería el ingreso de quien ya existe;
//   · el cuerpo de los consentimientos — es texto legal largo, en mayúsculas no se lee;
//   · `dim_fecha` y `ventas_historicas` — son tablas generadas/importadas, no las digita nadie.

/** Campos de texto escrito por personas, por modelo de Prisma. */
export const CAMPOS_MAYUSCULAS: Record<string, readonly string[]> = {
  Usuario: ["nombre"],
  Perfil: ["nombre", "descripcion"],
  Jornal: ["descripcion"],
  Caja: ["nombre", "ubicacion"],
  TurnoCaja: ["observacion_cierre"],
  MovimientoCaja: ["concepto", "referencia", "tercero"],
  BeneficiarioCaja: ["nombre", "documento"],
  TipoVisitante: ["nombre"],
  Tarifa: ["motivo_cambio"],
  MotivoCortesia: ["nombre"],
  AutorizadorCortesia: ["nombre", "cargo"],
  MedioPago: ["nombre"],
  Venta: ["motivo_anulacion", "comprador_nombre", "comprador_documento", "comprador_razon_social", "comprador_nit"],
  Cliente: ["nombre", "documento", "razon_social", "nit"],
  VentaDetalle: ["motivo_descuento"],
  VentaPago: ["referencia"],
  Manilla: ["motivo_anulacion"],
  Atraccion: ["nombre", "descripcion"],
  TurnoFila: ["motivo"],
  PuntoControl: ["nombre"],
  Acceso: ["motivo_denegacion"],
  TextoConsentimiento: ["titulo"],
  Consentimiento: [
    "nombre_firmante", "documento_firmante",
    "nombre_acudiente", "documento_acudiente", "parentesco",
  ],
  Proveedor: ["nombre", "nit_cedula", "contacto", "direccion", "ciudad", "tipo", "suministra", "observaciones"],
  MateriaPrima: ["nombre", "categoria", "observaciones"],
  InsumoGranja: ["nombre", "codigo", "observaciones"],
  MovimientoInsumo: ["motivo", "lote", "motivo_anulacion"],
  Fumigacion: ["zona", "plaga", "observaciones", "motivo_anulacion"],
  ProductoGranja: ["nombre"],
  Tratamiento: ["sintomas", "diagnostico", "indicaciones", "veterinario", "resultado", "motivo_anulacion"],
  SeguimientoTratamiento: ["nota"],
  MovimientoProducto: ["cliente", "motivo", "motivo_anulacion"],
  RubroGasto: ["nombre"],
  Gasto: ["descripcion", "numero_factura"],
  VentaOtra: ["linea", "descripcion", "motivo_anulacion"],
  CuentaTesoreria: ["nombre", "entidad", "observaciones"],
  MovimientoTesoreria: ["concepto", "tercero", "referencia", "motivo_anulacion"],
  ConceptoRetencion: ["nombre"],
  PagoProveedor: ["referencia", "motivo_anulacion"],
  CargoExtra: ["nombre"],
  JornadaExtra: ["observacion", "motivo_anulacion"],
  LiquidacionExtras: ["motivo_anulacion"],
  ClienteCredito: ["nombre", "contacto", "observaciones"],
  ContratoArriendo: ["descripcion"],
  CuentaCobrar: ["concepto", "motivo_anulacion"],
  AbonoCliente: ["referencia", "observacion", "motivo_anulacion"],
  PaqueteBono: ["nombre", "descripcion"],
  PaqueteBonoValor: ["motivo_cambio"],
  LoteBono: ["observaciones"],
  EntregaBono: ["motivo_vence", "observaciones", "motivo_anulacion"],
  EntregaBonoDetalle: ["descripcion"],
  RedencionBono: ["motivo_anulacion"],
  GastoRecurrente: ["descripcion"],
  AreaTrabajo: ["nombre", "descripcion"],
  Cargo: ["nombre"],
  Empleado: ["nombre", "tipo_documento", "documento", "unidad_negocio", "observaciones", "municipio", "direccion", "cuenta_titular"],
  CategoriaAnimal: ["nombre", "descripcion"],
  Recinto: ["nombre", "ubicacion", "descripcion"],
  Animal: ["nombre", "codigo", "especie", "raza", "observaciones"],
  TrasladoAnimal: ["motivo"],
  Alimento: ["nombre"],
  Racion: ["horario", "observaciones", "ordenado_por"],
  RegistroAlimentacion: ["motivo", "observaciones", "motivo_anulacion", "ordenado_por"],
  MovimientoAlimento: ["motivo"],
  CompraAlimento: ["numero_factura", "observaciones", "motivo_anulacion"],
  CategoriaEquipo: ["nombre", "descripcion"],
  Equipo: ["nombre", "codigo", "ubicacion", "marca", "modelo", "serie", "observaciones"],
  MantenimientoEquipo: ["descripcion", "responsable", "trabajos_realizados", "observaciones", "numero_factura", "motivo_cancelacion"],
  PlanMantenimiento: ["nombre"],
  ReporteFalla: ["descripcion", "solucion_sugerida", "motivo_cierre"],
  RepuestoMantenimiento: ["descripcion", "unidad"],
  Vehiculo: ["placa", "marca", "modelo"],
  SolicitanteVehiculo: ["nombre", "cargo"],
  SolicitudVehiculo: ["descripcion", "origen", "destino", "motivo_rechazo", "motivo_cancelacion", "observaciones"],
};

/** "maría josé " → "MARÍA JOSÉ". Respeta tildes y la Ñ. */
export function mayus(texto: string): string {
  return texto.trim().toLocaleUpperCase("es-CO");
}

/**
 * Devuelve una copia de `data` con los campos de texto de ese modelo en mayúsculas.
 * No toca nada más: los valores que no son texto, los campos fuera de la lista y los
 * `null` pasan intactos. Si el modelo no está en la lista, devuelve `data` tal cual.
 *
 * Soporta la forma `{ campo: { set: "texto" } }` que usa Prisma en algunos updates.
 */
export function aMayusculas<T>(modelo: string | undefined, data: T): T {
  const campos = modelo ? CAMPOS_MAYUSCULAS[modelo] : undefined;
  if (!campos || !data || typeof data !== "object" || Array.isArray(data)) return data;

  const fuente = data as Record<string, unknown>;
  let copia: Record<string, unknown> | null = null;

  for (const campo of campos) {
    const valor = fuente[campo];
    if (typeof valor === "string") {
      const nuevo = mayus(valor);
      if (nuevo !== valor) (copia ??= { ...fuente })[campo] = nuevo;
      continue;
    }
    // { nombre: { set: "..." } }
    if (valor && typeof valor === "object" && !Array.isArray(valor) && "set" in valor) {
      const envoltura = valor as { set?: unknown };
      if (typeof envoltura.set === "string") {
        const nuevo = mayus(envoltura.set);
        if (nuevo !== envoltura.set) (copia ??= { ...fuente })[campo] = { ...envoltura, set: nuevo };
      }
    }
  }

  return (copia ?? data) as T;
}

/** Operaciones de escritura de Prisma que llevan `data`. */
export const OPERACIONES_CON_DATA = [
  "create", "createMany", "createManyAndReturn",
  "update", "updateMany", "upsert",
] as const;
