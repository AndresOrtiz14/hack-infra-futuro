import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProveedorRepository } from '../../domain/repositories/proveedor.repository';
import { ProveedorNoEncontradoException } from '../../compras.exceptions';

export interface DesactivarProveedorInput {
  id: string;
}

export class DesactivarProveedorUseCase {
  constructor(private readonly proveedores: ProveedorRepository) {}

  async execute(input: DesactivarProveedorInput): Promise<void> {
    const proveedor = await this.proveedores.buscarPorId(UniqueEntityId.desde(input.id));
    if (proveedor == null) {
      throw new ProveedorNoEncontradoException(input.id);
    }
    proveedor.desactivar(); // RN-03: lanza si ya estaba inactivo
    await this.proveedores.guardar(proveedor);
  }
}
