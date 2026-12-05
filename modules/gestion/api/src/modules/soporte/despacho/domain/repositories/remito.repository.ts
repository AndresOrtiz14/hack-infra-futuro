import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Remito } from '../entities/remito.entity';

/**
 * Puerto de persistencia del agregado Remito. La implementación
 * (infrastructure) guarda el agregado con sus ítems en la misma transacción
 * y publica los eventos después de persistir.
 */
export abstract class RemitoRepository {
  abstract guardar(remito: Remito): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Remito | null>;
  /** Remitos en estado 'emitido' (despachados y aún sin venta), para el listado de pendientes. */
  abstract pendientesDeFacturar(): Promise<Remito[]>;
  /**
   * Las guías emitidas (por facturar, facturadas y anuladas, sin borradores)
   * con fecha entre `desde` y `hasta`, ambos incluidos, de la más nueva a la
   * más vieja. Del local activo, o de todos en "Todos los locales".
   */
  abstract delPeriodo(desde: Date, hasta: Date): Promise<Remito[]>;
  /** Próximo correlativo de remito del tenant (RN-06/RN-11); atómico en la implementación. */
  abstract proximoNumero(): Promise<number>;
}
