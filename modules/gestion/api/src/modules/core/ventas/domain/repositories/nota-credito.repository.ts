import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { NotaCredito } from '../entities/nota-credito.entity';
import { DocumentoVentaRepository } from './documento-venta.repository';

export abstract class NotaCreditoRepository extends DocumentoVentaRepository<NotaCredito> {
  abstract listar(comprobanteId?: UniqueEntityId): Promise<NotaCredito[]>;
  abstract totalAcreditadoPara(ventaId: UniqueEntityId): Promise<Money>;
  abstract proximoCorrelativo(): Promise<number>;

  /**
   * Track F5: emite la NC dentro de una sección crítica bloqueada por
   * `comprobanteId` (el adapter TypeORM usa un advisory lock de Postgres
   * transaccional, `pg_advisory_xact_lock`). Lee `yaAcreditado` y el próximo
   * correlativo YA CON el lock tomado, se los pasa a `emitir` (que hace
   * `nota.emitir(...)` — puede lanzar si excede el tope, en cuyo caso la
   * transacción entera se revierte y no queda folio "gastado"), y persiste el
   * resultado en la MISMA transacción. Dos emisiones concurrentes contra el
   * mismo comprobante se serializan: la segunda espera a que la primera
   * confirme (o revierta) antes de leer `yaAcreditado`.
   *
   * `notaId` existe para que EMITIR SEA IDEMPOTENTE (P5), igual que en
   * `ComprobanteVentaRepository.emitirConCorrelativo`: la nota se relee DENTRO
   * del candado y, si ya tiene correlativo, se devuelve como está — sin tomar
   * otro número, sin volver a sumarla al tope y sin pisar la fila.
   */
  abstract emitirConTope(
    comprobanteId: UniqueEntityId,
    notaId: UniqueEntityId,
    emitir: (yaAcreditado: Money, proximoCorrelativo: number) => NotaCredito,
  ): Promise<NotaCredito>;
}
