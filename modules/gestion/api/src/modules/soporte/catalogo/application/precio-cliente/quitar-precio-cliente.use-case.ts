import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { PrecioClienteRepository } from '../../domain/repositories/precio-cliente.repository';

export interface QuitarPrecioClienteInput {
  productoId: string;
  clienteId: string;
}

/** Quita el precio especial: el cliente vuelve a pagar el precio de lista. */
export class QuitarPrecioClienteUseCase {
  constructor(private readonly precios: PrecioClienteRepository) {}

  /** Devuelve el precio especial que tenía (`null` si no tenía): es lo que queda en la bitácora. */
  async execute(input: QuitarPrecioClienteInput): Promise<{ productoId: string; clienteId: string; precioAnterior: number | null }> {
    const productoId = UniqueEntityId.desde(input.productoId);
    const clienteId = UniqueEntityId.desde(input.clienteId);
    const tenia = await this.precios.precioPara(productoId, clienteId);
    await this.precios.eliminarPara(productoId, clienteId);
    return { productoId: input.productoId, clienteId: input.clienteId, precioAnterior: tenia?.precio.pesos ?? null };
  }
}
