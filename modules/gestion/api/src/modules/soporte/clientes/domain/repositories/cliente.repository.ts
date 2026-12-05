import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Cliente } from '../entities/cliente.entity';

/**
 * Puerto de persistencia del agregado Cliente. La implementación (ORM) vive
 * en infrastructure; acá solo el contrato que necesitan los casos de uso.
 */
export abstract class ClienteRepository {
  abstract guardar(cliente: Cliente): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Cliente | null>;
  /** Todos los clientes del tenant (para selectores/listados de la UI). */
  abstract listar(): Promise<Cliente[]>;
  abstract buscarPorRut(rut: Rut): Promise<Cliente | null>;
  /** La contraparte sembrada de boletas de mostrador (única por tenant). */
  abstract buscarConsumidorFinal(): Promise<Cliente | null>;
  /** RN-06: soporte para la unicidad de RUT, que se valida en el caso de uso. */
  abstract existeRut(rut: Rut): Promise<boolean>;
}
