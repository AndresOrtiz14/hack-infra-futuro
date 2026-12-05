import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProveedorRepository } from '../../domain/repositories/proveedor.repository';
import { ProveedorNoEncontradoException } from '../../compras.exceptions';

export interface ReactivarProveedorInput {
  id: string;
}

/**
 * Vuelve a poner en la lista a un proveedor quitado.
 *
 * Es la salida que faltaba: quitar a alguien por error, o volver a comprarle
 * después de un tiempo, dejaba al negocio sin poder cargarle facturas, porque
 * crearlo de nuevo chocaba con su propio RUT.
 */
export class ReactivarProveedorUseCase {
  constructor(private readonly proveedores: ProveedorRepository) {}

  async execute(input: ReactivarProveedorInput): Promise<void> {
    const proveedor = await this.proveedores.buscarPorId(UniqueEntityId.desde(input.id));
    if (proveedor == null) {
      throw new ProveedorNoEncontradoException(input.id);
    }
    proveedor.reactivar(); // lanza si ya estaba en la lista
    await this.proveedores.guardar(proveedor);
  }
}
