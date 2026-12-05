import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { PrecioCliente } from '../../domain/entities/precio-cliente.entity';
import { PrecioClienteRepository } from '../../domain/repositories/precio-cliente.repository';

export interface FijarPrecioClienteInput {
  productoId: string;
  clienteId: string;
  precio: number;
}

/** Lo que cambió: es lo que queda en la bitácora. */
export interface PrecioClienteFijado {
  productoId: string;
  clienteId: string;
  /** El precio especial que tenía, o `null` si no tenía. */
  precioAnterior: number | null;
  precio: number;
}

/** Fija (crea o actualiza) el precio especial de un producto para un cliente. */
export class FijarPrecioClienteUseCase {
  constructor(private readonly precios: PrecioClienteRepository) {}

  async execute(input: FijarPrecioClienteInput): Promise<PrecioClienteFijado> {
    const productoId = UniqueEntityId.desde(input.productoId);
    const clienteId = UniqueEntityId.desde(input.clienteId);
    const precio = Money.desdePesos(input.precio);
    const fijado = { productoId: input.productoId, clienteId: input.clienteId, precio: precio.pesos };

    const existente = await this.precios.precioPara(productoId, clienteId);
    if (existente != null) {
      const precioAnterior = existente.precio.pesos;
      existente.actualizarPrecio(precio);
      await this.precios.guardar(existente);
      return { ...fijado, precioAnterior };
    }
    await this.precios.guardar(PrecioCliente.crear(productoId, clienteId, precio));
    return { ...fijado, precioAnterior: null };
  }
}
