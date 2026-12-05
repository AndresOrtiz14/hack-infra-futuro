import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { BandejaDeFacturasRepository } from '../../domain/repositories/bandeja-de-facturas.repository';
import { DocumentoDeLaBandejaNoEncontradoException } from '../../compras.exceptions';

/**
 * El archivo de un documento de la bandeja, tal cual llegó, para revisarlo con
 * la misma pantalla que el XML que se sube a mano.
 */
export class ArchivoDeLaBandejaUseCase {
  constructor(private readonly bandeja: BandejaDeFacturasRepository) {}

  async execute(id: string): Promise<{ nombreArchivo: string; xml: string }> {
    const encontrado = await this.bandeja.archivo(UniqueEntityId.desde(id));
    if (encontrado === null) throw new DocumentoDeLaBandejaNoEncontradoException();
    return encontrado;
  }
}
