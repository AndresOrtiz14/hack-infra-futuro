import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { BandejaDeFacturasRepository } from '../../domain/repositories/bandeja-de-facturas.repository';
import { DocumentoDeLaBandejaNoEncontradoException } from '../../compras.exceptions';

/**
 * Sacar de la bandeja lo que no se va a cargar: algo que no era para acá, o una
 * nota que se resolvió a mano. No se borra: el archivo es el documento.
 */
export class DescartarDeLaBandejaUseCase {
  constructor(private readonly bandeja: BandejaDeFacturasRepository) {}

  async execute(id: string, ahora: Date = new Date()): Promise<void> {
    const descartado = await this.bandeja.descartar(UniqueEntityId.desde(id), ahora);
    if (!descartado) throw new DocumentoDeLaBandejaNoEncontradoException();
  }
}
