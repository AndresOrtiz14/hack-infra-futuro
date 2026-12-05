import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Proveedor } from '../entities/proveedor.entity';

/**
 * Puerto de persistencia del agregado Proveedor. La implementación (ORM) vive
 * en infrastructure y aísla por tenant; acá solo el contrato que consumen los
 * casos de uso. `buscarPorRut` es best-effort: hay proveedores informales sin
 * RUT (RN-02), por lo que la búsqueda por RUT solo aplica a los que lo tienen.
 */
export abstract class ProveedorRepository {
  abstract guardar(proveedor: Proveedor): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Proveedor | null>;
  abstract buscarPorRut(rut: Rut): Promise<Proveedor | null>;
  abstract listarActivos(): Promise<Proveedor[]>;
  /**
   * Activos y quitados. Lo necesita la pantalla para ofrecer reactivar, y las
   * facturas de un proveedor quitado para seguir diciendo de quién son.
   */
  abstract listarTodos(): Promise<Proveedor[]>;
}
