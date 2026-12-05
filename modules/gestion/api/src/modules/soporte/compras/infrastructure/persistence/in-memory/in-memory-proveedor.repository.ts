import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Proveedor } from '../../../domain/entities/proveedor.entity';
import { ProveedorRepository } from '../../../domain/repositories/proveedor.repository';

/**
 * Implementación en memoria de `ProveedorRepository`. Guarda por id (upsert,
 * heredado de la base tenant-aware); agrega los finders propios.
 */
export class InMemoryProveedorRepository
  extends InMemoryRepository<Proveedor>
  implements ProveedorRepository
{
  async buscarPorRut(rut: Rut): Promise<Proveedor | null> {
    return this.todos().find((p) => p.rut != null && p.rut.valor === rut.valor) ?? null;
  }

  async listarActivos(): Promise<Proveedor[]> {
    return this.todos().filter((p) => p.activo);
  }

  async listarTodos(): Promise<Proveedor[]> {
    return this.todos();
  }
}
