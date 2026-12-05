import { ProveedorPos } from '../value-objects/proveedor-pos.vo';
import { ClaveMedioPagoPos } from '../value-objects/medio-pago-pos.vo';
import { TarjetaDelCobro } from '../value-objects/tarjeta-del-cobro';

/** Lo que necesita cualquier proveedor para poner un cobro en su máquina. */
export interface SolicitudCobroTerminal {
  /** Id del intento: viaja como clave de idempotencia del proveedor. */
  idempotencyKey: string;
  /** Serie de la máquina destino ante el proveedor. */
  serial: string;
  /** Credencial del comercio (API key de TUU, token de Mercado Pago). Null solo en el simulado. */
  credencial: string | null;
  montoPesos: number;
  /**
   * Preferencia de la caja, si la hay. `null` = no se le dice nada a la máquina.
   *
   * Qué hace cada proveedor con esto es cosa suya: TUU la respeta, Mercado Pago
   * Point solo la PRESELECCIONA (la máquina igual le ofrece el menú al cliente,
   * y por eso el medio que vale es el que informa el pago, no este).
   */
  medioPago: ClaveMedioPagoPos | null;
  descripcion: string | null;
}

/** Con qué se pregunta por (o se cancela) un cobro ya mandado. */
export interface ConsultaCobroTerminal {
  /** Id del intento (TUU consulta por acá). */
  idempotencyKey: string;
  /**
   * Id que el PROVEEDOR le puso al cobro al aceptarlo (el order id de
   * Mercado Pago). Null si el proveedor no devuelve uno o aún no lo aceptó.
   */
  referenciaProveedor: string | null;
  credencial: string | null;
}

/**
 * Respuesta normalizada de cualquier proveedor, en los términos del dominio.
 *
 * - `en_terminal`: la máquina lo tiene (o lo está por mostrar). Seguir esperando.
 * - `sin_respuesta`: el proveedor no sabe decir cómo va (Mercado Pago pide
 *   "mirar la máquina", o no hay a quién preguntarle todavía).
 * - `aprobado` | `rechazado` | `cancelado`: final.
 */
export interface ResultadoProveedor {
  estado: 'en_terminal' | 'sin_respuesta' | 'aprobado' | 'rechazado' | 'cancelado';
  /** Id propio del proveedor para este cobro, si lo asigna al aceptarlo. */
  referenciaProveedor?: string;
  /** Por qué no se pagó, YA TRADUCIDO para la persona. Nunca el texto crudo del proveedor. */
  motivoRechazo?: string;
  /** La tarjeta con que pagó el cliente, si el proveedor la informa. */
  tarjeta?: TarjetaDelCobro;
  /** El código de autorización del pago. */
  autorizacion?: string;
  /**
   * Lo que el proveedor dice que cobró, en pesos, si lo informa. Un aprobado
   * por otro monto que el del cobro no completa la venta (P23).
   */
  montoPesos?: number;
  /** La respuesta cruda del proveedor, para conciliar. Nunca se muestra. */
  respuesta?: Record<string, unknown>;
}

/** Devolver un pago aprobado, total o parcial (M5). */
export interface SolicitudDevolucion {
  /** Clave de idempotencia de ESTA devolución (no la del cobro). */
  idempotencyKey: string;
  referenciaProveedor: string | null;
  credencial: string | null;
  montoPesos: number;
  /** `true` = todo lo cobrado; `false` = solo `montoPesos`. */
  total: boolean;
}

export interface ResultadoDevolucion {
  /** `en_proceso`: el proveedor la aceptó pero todavía no la confirma. */
  estado: 'devuelta' | 'en_proceso';
  referenciaDevolucion?: string;
}

export interface ConsultaMaquina {
  serial: string;
  credencial: string | null;
}

/** Lo que el proveedor sabe de la máquina (para "Probar" y "la máquina no contesta"). */
export interface EstadoDeLaMaquina {
  /** El proveedor la reconoce como una máquina del comercio. */
  existe: boolean;
  /** `integrado` = recibe cobros por API (modo PDV en Mercado Pago). `null` = el proveedor no lo informa. */
  modo: 'integrado' | 'normal' | null;
}

/**
 * EL PUERTO DEL PLAN MULTI-MÁQUINA: un contrato, un adaptador por marca.
 *
 * El dominio pide "pon este cobro en esta máquina y cuéntame cómo va" y no
 * sabe si atrás hay TUU (HTTP directo), Mercado Pago (Orders API) o el
 * simulador. Sumar una marca = implementar esta clase y registrarla en el
 * catálogo del módulo; los casos de uso no se tocan.
 */
export abstract class ProveedorTerminalPort {
  /**
   * Cada cuántos segundos, como mínimo, se le puede preguntar por un mismo
   * cobro sin abusar (NF-4). La pantalla consulta cada 2 s; esto decide cuándo
   * esa consulta llega de verdad al proveedor. `revisar` y el barrido con
   * aviso del proveedor se lo saltan.
   */
  abstract readonly segundosEntreConsultas: number;

  /**
   * Manda el cobro a la máquina. Devuelve `en_terminal` si el proveedor lo
   * aceptó; si lo resuelve en el acto (el simulado), puede devolver un estado
   * final.
   *
   * Lanza `ProveedorRechazoElEnvioException` SOLO cuando el proveedor dijo que
   * no lo tomó: ahí no hay plata en juego. Cualquier otro error (sin red, se
   * pasó el tiempo, proveedor caído) se lanza tal cual y el intento queda
   * `sin_respuesta`: puede que la máquina lo tenga.
   */
  abstract enviarCobro(solicitud: SolicitudCobroTerminal): Promise<ResultadoProveedor>;

  /** Pregunta por un cobro ya mandado. Un error = "no sé", nunca un rechazo. */
  abstract consultarCobro(consulta: ConsultaCobroTerminal): Promise<ResultadoProveedor>;

  /**
   * Intenta sacar el cobro de la máquina cuando la persona desiste y el cobro
   * no llegó a ella. Es de mejor esfuerzo: si el proveedor no lo soporta (TUU)
   * o falla, no pasa nada — la cancelación que vale es la local.
   */
  abstract cancelarCobro(consulta: ConsultaCobroTerminal): Promise<void>;

  /**
   * Devuelve un pago aprobado (M5). El que no puede devolver por API lanza
   * `DevolverEnLaMaquinaException` con lo que hay que hacer en la máquina.
   */
  abstract devolver(solicitud: SolicitudDevolucion): Promise<ResultadoDevolucion>;

  /** Solo los proveedores que lo saben decir (Mercado Pago): si la máquina existe y en qué modo está. */
  estadoDeLaMaquina?(consulta: ConsultaMaquina): Promise<EstadoDeLaMaquina>;
}

/** Resuelve el adaptador que habla el idioma de la máquina dada. */
export abstract class CatalogoProveedoresTerminal {
  abstract para(proveedor: ProveedorPos): ProveedorTerminalPort;
}
