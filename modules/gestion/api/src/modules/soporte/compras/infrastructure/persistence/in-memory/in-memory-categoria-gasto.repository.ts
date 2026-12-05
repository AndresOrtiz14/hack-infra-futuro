import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { CategoriaGasto } from '../../../domain/entities/categoria-gasto.entity';
import { CategoriaGastoRepository } from '../../../domain/repositories/categoria-gasto.repository';

/**
 * Implementación en memoria de `CategoriaGastoRepository`. `existeNombre`
 * compara sin distinguir mayúsculas ni espacios de borde, tal como lo hará la
 * constraint única del adaptador real (RN-17). Guarda por id (base tenant-aware).
 */
export class InMemoryCategoriaGastoRepository
  extends InMemoryRepository<CategoriaGasto>
  implements CategoriaGastoRepository
{
  async listarActivas(): Promise<CategoriaGasto[]> {
    return this.todos().filter((c) => c.activa);
  }

  async existeNombre(nombre: string): Promise<boolean> {
    const buscado = nombre.trim().toLowerCase();
    return this.todos().some((c) => c.nombre.toLowerCase() === buscado);
  }
}
