import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoVenta } from '../../domain/entities/documento-venta';
import { DocumentoVentaRepository } from '../../domain/repositories/documento-venta.repository';
import { ComprobanteNoEncontradoException } from '../../ventas.exceptions';

export class ConsultarDocumentoUseCase<T extends DocumentoVenta<any>> {
  constructor(
    private readonly repositorio: DocumentoVentaRepository<T>,
    private readonly mapper: (documento: T) => any
  ) {}

  async execute(documentoId: string): Promise<any> {
    const id = UniqueEntityId.desde(documentoId);
    const documento = await this.repositorio.buscarPorId(id);
    if (!documento) {
      throw new ComprobanteNoEncontradoException(documentoId);
    }
    return this.mapper(documento);
  }
}
