import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotaDebito } from '../entities/nota-debito.entity';
import { DocumentoVentaRepository } from './documento-venta.repository';

export abstract class NotaDebitoRepository extends DocumentoVentaRepository<NotaDebito> {
  abstract listar(comprobanteId?: UniqueEntityId): Promise<NotaDebito[]>;
  abstract proximoCorrelativo(): Promise<number>;

  /**
   * Track P2 (post-F5): mismo problema que `ComprobanteVentaRepository` — el
   * correlativo de ND es tenant-wide (no se distingue por tipo), así que el
   * advisory lock del adapter TypeORM se toma por `tenantId` solo. Ver
   * `NotaCreditoRepository.emitirConTope` (Track F5) para el patrón original.
   *
   * `notaId` existe para que EMITIR SEA IDEMPOTENTE (P5): la nota se relee
   * DENTRO del candado y, si ya tiene correlativo, se devuelve como está, sin
   * tomar otro número ni pisar la fila. Mismo defecto y mismo arreglo que el
   * comprobante (el doble clic con el wifi caído).
   */
  abstract emitirContraComprobante(
    comprobanteId: UniqueEntityId,
    notaId: UniqueEntityId,
    emitir: (proximoCorrelativo: number) => NotaDebito,
  ): Promise<NotaDebito>;
}
