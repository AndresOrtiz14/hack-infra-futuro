import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Receta } from '../entities/receta.entity';

export abstract class RecetaRepository {
  /** Guarda la receta del plato, reemplazando la anterior si había. */
  abstract guardar(receta: Receta): Promise<void>;
  abstract buscarPorPlato(platoId: UniqueEntityId): Promise<Receta | null>;
  abstract eliminarDePlato(platoId: UniqueEntityId): Promise<void>;
  /** Los productos del negocio que tienen receta cargada. */
  abstract listarPlatosConReceta(): Promise<UniqueEntityId[]>;
  /** Los productos que entran como insumo en alguna receta del negocio, sin repetir. */
  abstract listarInsumosUsados(): Promise<UniqueEntityId[]>;
  /** Los productos cuya receta lleva alguno de esos insumos, sin repetir. */
  abstract platosQueUsan(insumoIds: UniqueEntityId[]): Promise<UniqueEntityId[]>;
}
