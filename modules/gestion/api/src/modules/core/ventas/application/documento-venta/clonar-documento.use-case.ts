import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoVenta } from '../../domain/entities/documento-venta';
import { DocumentoVentaRepository } from '../../domain/repositories/documento-venta.repository';
import { ComprobanteNoEncontradoException } from '../../ventas.exceptions';

export interface ClonarDocumentoInput {
  documentoId: string;
}

export interface ClonarDocumentoOutput {
  id: string;
}

export class ClonarDocumentoUseCase<T extends DocumentoVenta<any>> {
  constructor(private readonly repositorio: DocumentoVentaRepository<T>) {}

  async execute(input: ClonarDocumentoInput): Promise<ClonarDocumentoOutput> {
    const id = UniqueEntityId.desde(input.documentoId);
    const documento = await this.repositorio.buscarPorId(id);
    if (!documento) {
      throw new ComprobanteNoEncontradoException(input.documentoId);
    }

    const borradorClonado = documento.clonar();
    await this.repositorio.guardar(borradorClonado as T);

    return { id: borradorClonado.id.toString() };
  }
}
