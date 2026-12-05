import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';

export class ObtenerXmlDteUseCase {
  constructor(
    private readonly documentos: DocumentoTributarioRepository,
  ) {}

  async execute(origenId: string): Promise<string | null> {
    const doc = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(origenId));
    if (!doc || !doc.xmlFirmado) return null;
    return doc.xmlFirmado;
  }
}
