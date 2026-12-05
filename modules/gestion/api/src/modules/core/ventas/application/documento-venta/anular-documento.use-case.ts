import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { DocumentoVenta } from '../../domain/entities/documento-venta';
import { DocumentoVentaRepository } from '../../domain/repositories/documento-venta.repository';
import { ComprobanteNoEncontradoException } from '../../ventas.exceptions';

export interface AnularDocumentoInput {
  documentoId: string;
}

export class AnularDocumentoUseCase<T extends DocumentoVenta<any>> {
  constructor(
    private readonly repositorio: DocumentoVentaRepository<T>,
    private readonly publisher: EventPublisher
  ) {}

  async execute(input: AnularDocumentoInput): Promise<void> {
    const id = UniqueEntityId.desde(input.documentoId);
    const documento = await this.repositorio.buscarPorId(id);
    if (!documento) {
      throw new ComprobanteNoEncontradoException(input.documentoId);
    }

    documento.anular();
    await this.repositorio.guardar(documento);
    await this.publisher.publish(documento.pullDomainEvents());
  }
}
