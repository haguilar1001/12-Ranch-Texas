import type { TipoLinea } from "./calculo";
import type { EntradaBono } from "../bonos/taquilla";

export interface EntradaLinea {
  tipo_visitante_id: string;
  cantidad: number;
  tipo_linea: TipoLinea;
  motivo_cortesia_id?: string | null;
  /** A nombre de quién entró la cortesía. El motivo dice por qué; esto dice a quién. */
  beneficiario?: string | null;
  /**
   * El cajero ya verificó el bono o el QR en la aplicación de bonos de su PC.
   * Obligatorio en los tipos con `requiere_escaneo`; el servidor lo exige.
   */
  escaneado?: boolean;
  autorizado_por?: string | null;
  /**
   * Descuento: cuánto se cobra por unidad. Se omite si se cobra la tarifa completa.
   * El servidor lo recorta al rango [0, tarifa vigente] — nunca confía en este número.
   */
  valor_cobrado?: number | null;
  motivo_descuento?: string | null;
}

export interface EntradaPago {
  medio_pago_id: string;
  monto: number;
}

export interface EntradaVenta {
  lineas: EntradaLinea[];
  /**
   * Bonos empresariales a redimir en este tiquete (empresa + lote/año + paquete + cantidad).
   * El precio NO viene de aquí: el servidor lo toma de la línea de entrega del bono, bajo bloqueo.
   */
  bonos?: EntradaBono[];
  /** Códigos QR de bonos escaneados: cada uno es un bono (una manilla) de un solo uso. */
  bonos_qr?: string[];
  pagos: EntradaPago[];
  /**
   * Llave que identifica ESTE intento de registro. La taquilla la genera una vez por
   * venta y la repite si tiene que reintentar (por ejemplo si se cayó el internet y no
   * supo si la venta entró). El servidor devuelve la venta ya creada en vez de repetirla.
   */
  clave_idempotencia?: string;
  comprador_nombre?: string;
  comprador_documento?: string;
  comprador_celular?: string;
  comprador_email?: string;
  /** Solo si la compra queda a nombre de una empresa (para el recibo de caja). */
  comprador_razon_social?: string;
  comprador_nit?: string;
}

export type ResultadoVenta =
  /** `repetida` avisa que este intento ya estaba grabado: no se creó nada nuevo. */
  | { ok: true; numero_venta: number; venta_id: string; repetida?: boolean }
  | { ok: false; error: string };

/** Contexto de ejecución de la venta (cajero + turno + caja). */
export interface ContextoVenta {
  usuarioId: string;
  usuarioNombre: string;
  usuarioRol: string;
  turnoId: string;
  cajaNombre: string;
  /** Día de Bogotá (YYYY-MM-DD) con el que se juzgan vencimientos y el corte de los bonos viejos. Por defecto, hoy. Solo para scripts de prueba. */
  hoy?: string;
}
