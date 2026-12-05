import { RcofEnvio } from '../entities/rcof-envio.entity';

export abstract class RcofEnvioRepository {
  /**
   * OJO: cuando la fila es NUEVA y su día ya tiene un envío en vuelo, el
   * índice único parcial (`UQ_rcof_en_vuelo_por_dia`) hace fallar el INSERT —
   * y ESE fallo es el contrato: la reserva del día se pierde contra quien
   * llegó primero, no se pisa. El doble in-memory lo emula.
   */
  abstract guardar(envio: RcofEnvio): Promise<void>;
  /** Todos los envíos de un día chileno, en orden de secuencia. */
  abstract delDia(dia: string): Promise<RcofEnvio[]>;
  /** Los 'enviado' que esperan veredicto del SII. */
  abstract pendientesDeVeredicto(): Promise<RcofEnvio[]>;
  /** Los 'enviando' cuyo intento empezó en o antes de `limite`: reservas de un proceso que murió entre subir y anotar. */
  abstract atascadosEnEnvio(limite: Date): Promise<RcofEnvio[]>;
}
