import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoVenta } from '../../domain/entities/documento-venta';
import { DocumentoVentaRepository } from '../../domain/repositories/documento-venta.repository';
import { ComprobanteNoEncontradoException } from '../../ventas.exceptions';

export interface QuitarLineaInput {
  documentoId: string;
  lineaId: string;
}

export class QuitarLineaUseCase<T extends DocumentoVenta<any>> {
  constructor(private readonly repositorio: DocumentoVentaRepository<T>) {}

  async execute(input: QuitarLineaInput): Promise<void> {
    const id = UniqueEntityId.desde(input.documentoId);
    const documento = await this.repositorio.buscarPorId(id);
    if (!documento) {
      throw new ComprobanteNoEncontradoException(input.documentoId);
    }

    documento.quitarLinea(UniqueEntityId.desde(input.lineaId));
    await this.repositorio.guardar(documento);
  }
}
