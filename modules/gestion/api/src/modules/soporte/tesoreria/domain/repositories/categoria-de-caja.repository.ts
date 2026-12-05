import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CategoriaDeCaja } from '../entities/categoria-de-caja.entity';

/**
 * Puerto de persistencia de CategoriaDeCaja.
 *
 * `eliminar` también DESVINCULA la categoría de las cuentas que la usaban
 * (quedan sin categoría, no huérfanas apuntando a un id muerto): es parte del
 * contrato porque las dos escrituras tienen que commitearse juntas.
 */
export abstract class CategoriaDeCajaRepository {
  abstract guardar(categoria: CategoriaDeCaja): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<CategoriaDeCaja | null>;
  /** Todas las del tenant: predefinidas primero, después alfabético. */
  abstract listar(): Promise<CategoriaDeCaja[]>;
  abstract eliminar(id: UniqueEntityId): Promise<void>;
}
