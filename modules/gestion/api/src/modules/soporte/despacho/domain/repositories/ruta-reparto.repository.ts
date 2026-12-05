import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RutaReparto } from '../entities/ruta-reparto.entity';

export abstract class RutaRepartoRepository {
  abstract guardar(ruta: RutaReparto): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<RutaReparto | null>;
  /**
   * Lee la ruta CON SU FILA TOMADA, corre `trabajo` y la guarda, todo en una
   * transacción: si `trabajo` falla, la ruta queda como estaba. `null` si no
   * existe en este negocio.
   */
  abstract conCandado<R>(id: UniqueEntityId, trabajo: (ruta: RutaReparto) => Promise<R>): Promise<R | null>;
  /**
   * Las rutas que no se han cerrado y llevan ese pedido, de cualquier día y
   * local del negocio: anular el pedido lo saca de ellas. Opcional, como los
   * puertos que se agregan después: sin esto, anular no mira las rutas.
   */
  rutasAbiertasCon?(pedidoId: UniqueEntityId): Promise<UniqueEntityId[]>;
  /** Las rutas de un día, del local activo. */
  abstract listarDelDia(fecha: Date): Promise<RutaReparto[]>;
}
