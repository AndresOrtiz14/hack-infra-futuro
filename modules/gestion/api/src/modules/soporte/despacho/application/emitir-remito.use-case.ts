import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { RemitoRepository } from '../domain/repositories/remito.repository';
import { RemitoNoEncontradoException } from '../despacho.exceptions';

export interface EmitirRemitoInput {
  remitoId: string;
}

export interface EmitirRemitoOutput {
  numero: number;
}

/**
 * Emite el remito: le asigna correlativo, lo congela (deja de ser editable) y
 * publica remito.emitido para que inventario descuente el stock despachado.
 */
export class EmitirRemitoUseCase {
  constructor(
    private readonly remitos: RemitoRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: EmitirRemitoInput): Promise<EmitirRemitoOutput> {
    const remito = await this.remitos.buscarPorId(UniqueEntityId.desde(input.remitoId));
    if (remito == null) {
      throw new RemitoNoEncontradoException(input.remitoId);
    }
    const numero = await this.remitos.proximoNumero();
    remito.emitir(numero); // valida borrador + con ítems
    await this.remitos.guardar(remito);
    await this.publisher.publish(remito.pullDomainEvents());
    return { numero };
  }
}
