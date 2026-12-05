import { MedioInformadoPorLaMaquina } from '../../domain/value-objects/tarjeta-del-cobro';

/** El cobro que aprobó la máquina, listo para entrar a la caja. */
export interface CobroDeLaMaquina {
  /** `pagopos:{intentoId}`: el mismo intento entregado dos veces es un solo cobro. */
  claveIdempotencia: string;
  intentoId: string;
  ventaId: string;
  montoPesos: number;
  /** El medio REAL, el que informó la máquina. Puede ser efectivo: el cliente lo elige ahí. */
  medioPago: MedioInformadoPorLaMaquina;
  /**
   * La cuenta de la máquina; `null` = la que el local tiene configurada para ese
   * medio. El efectivo va SIEMPRE con `null`: esa plata quedó en el cajón.
   */
  cuentaId: string | null;
  autorizacion: string | null;
  marca: string | null;
  ultimos4: string | null;
  /**
   * EN QUÉ TURNO CAE: la hora en que la caja le mandó el cobro a la máquina,
   * dentro del turno de la venta (#27 de la lista del 29-11). Un aprobado que
   * llega tarde ya no cae en el turno siguiente. `null` (el intento no tenía
   * turno abierto) = la hora del servidor, como siempre.
   */
  pagadoEn: Date | null;
}

/**
 * COMPLETAR LA VENTA CUANDO LA MÁQUINA APRUEBA, visto desde `pagos`.
 *
 * `pagos` no emite documentos ni mueve la caja: le pide a ventas que emita el
 * borrador y a tesorería que registre el cobro, por este contrato. La lectura
 * de la venta es la de siempre (`MontoDeLaVentaPort`); esto es solo lo que
 * escribe. La implementación vive en infraestructura y reutiliza los casos de
 * uso que ya usa el punto de venta, así la venta con máquina y la venta a mano
 * pasan por las mismas reglas.
 *
 * Las dos escrituras son idempotentes: emitir una venta ya emitida devuelve la
 * que quedó, y el cobro con la misma clave es el mismo cobro. Lo que una regla
 * del negocio no deja hacer (una factura sin los datos del cliente, un medio
 * sin cuenta) lanza `VentaDelCobroNoSePudoCompletarException` con el motivo en
 * palabras; cualquier otra falla sale tal cual, para que el buzón reintente.
 */
export abstract class VentaDelCobroPort {
  /** Emite el borrador con el tipo de documento que eligió el cajero. */
  abstract emitir(ventaId: string): Promise<void>;

  /** Registra el cobro a nombre del cliente de la venta. */
  abstract registrarCobro(cobro: CobroDeLaMaquina): Promise<void>;
}
