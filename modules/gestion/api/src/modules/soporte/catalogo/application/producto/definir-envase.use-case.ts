import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';

export interface DefinirEnvaseInput {
  id: string;
  /** Lo que se cobra por el envase no devuelto. `null` saca el envase retornable. */
  deposito: number | null;
}

/** Define cuánto vale el envase retornable de un producto. */
export class DefinirEnvaseUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: DefinirEnvaseInput): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    producto.definirDepositoEnvase(
      input.deposito === null ? null : Money.desdePesos(input.deposito),
    );
    await this.productos.guardar(producto);
  }
}
