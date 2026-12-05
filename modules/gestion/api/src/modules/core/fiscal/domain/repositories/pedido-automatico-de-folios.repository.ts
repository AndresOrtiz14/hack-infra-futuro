import { PedidoAutomaticoDeFolios } from '../entities/pedido-automatico-de-folios.entity';

/**
 * El pedido automático de folios de cada tipo de documento, uno por tipo por
 * negocio.
 *
 * Dos caminos de escritura que NO se pisan: lo que elige el dueño
 * (`guardarConfiguracion`) y lo que pasó en una vuelta del proceso
 * (`registrarVuelta`). Si el dueño apaga el pedido mientras el proceso está
 * hablando con el SII, el resultado del proceso no le vuelve a prender nada.
 */
export abstract class PedidoAutomaticoDeFoliosRepository {
  /** Los configurados del negocio activo. */
  abstract listar(): Promise<PedidoAutomaticoDeFolios[]>;

  abstract buscar(tipoDte: number): Promise<PedidoAutomaticoDeFolios | null>;

  /**
   * Guarda la elección del dueño (activo, cantidad, cada cuántos días) y lo que
   * guardar reinicia: los fallos y la próxima revisión. No toca el último
   * intento ni el candado.
   */
  abstract guardarConfiguracion(pedido: PedidoAutomaticoDeFolios): Promise<void>;

  /**
   * EL CANDADO CONTRA DOS PEDIDOS A LA VEZ. Toma la fila para pedir y dice si la
   * ganó. La gana solo si nadie la tiene, o si quien la tomó lleva más de
   * `MINUTOS_DEL_CANDADO` sin soltarla (se cayó a la mitad).
   *
   * Tiene que ser UNA operación que pregunta y toma a la vez, no leer y después
   * escribir: dos réplicas, o dos vueltas del proceso, pueden llegar en el
   * mismo instante, y pedir folios no se deshace. Un pedido doble es un rango
   * quemado.
   */
  abstract reclamar(tipoDte: number, ahora: Date): Promise<boolean>;

  /**
   * Guarda lo que pasó en la vuelta (el intento, los fallos, la próxima
   * revisión), encola sus eventos y suelta el candado, todo en una transacción.
   * No toca lo que elige el dueño.
   */
  abstract registrarVuelta(pedido: PedidoAutomaticoDeFolios): Promise<void>;

  /** Suelta el candado sin registrar nada: se reclamó y al final no hubo qué hacer. */
  abstract soltar(tipoDte: number): Promise<void>;
}
