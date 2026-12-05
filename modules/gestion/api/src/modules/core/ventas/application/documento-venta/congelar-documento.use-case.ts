import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoVenta } from '../../domain/entities/documento-venta';
import { DocumentoVentaRepository } from '../../domain/repositories/documento-venta.repository';
import { ComprobanteNoEncontradoException } from '../../ventas.exceptions';

export interface CongelarDocumentoInput {
  documentoId: string;
  folio: number;
}

export class CongelarDocumentoUseCase<T extends DocumentoVenta<any>> {
  constructor(private readonly repositorio: DocumentoVentaRepository<T>) {}

  async execute(input: CongelarDocumentoInput): Promise<void> {
    const id = UniqueEntityId.desde(input.documentoId);
    const documento = await this.repositorio.buscarPorId(id);
    if (!documento) {
      throw new ComprobanteNoEncontradoException(input.documentoId);
    }

    documento.congelar(input.folio);
    await this.repositorio.guardar(documento);
  }
}
