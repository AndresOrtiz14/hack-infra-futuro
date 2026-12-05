import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Cliente } from '../../../domain/entities/cliente.entity';
import { ClienteRepository } from '../../../domain/repositories/cliente.repository';

/**
 * Implementación en memoria de `ClienteRepository`. La unicidad de RUT (RN-06)
 * y del Consumidor Final (RN-07) las sostienen los finders que consulta el
 * caso de uso; el adaptador real las respaldará con constraints.
 */
export class InMemoryClienteRepository
  extends InMemoryRepository<Cliente>
  implements ClienteRepository
{
  async listar(): Promise<Cliente[]> {
    return this.todos();
  }

  async buscarPorRut(rut: Rut): Promise<Cliente | null> {
    return this.todos().find((c) => c.rut != null && c.rut.valor === rut.valor) ?? null;
  }

  async buscarConsumidorFinal(): Promise<Cliente | null> {
    return this.todos().find((c) => c.esConsumidorFinal) ?? null;
  }

  async existeRut(rut: Rut): Promise<boolean> {
    return (await this.buscarPorRut(rut)) != null;
  }
}
