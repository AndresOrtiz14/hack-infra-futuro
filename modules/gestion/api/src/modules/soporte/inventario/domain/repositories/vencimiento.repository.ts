import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Vencimiento } from '../entities/vencimiento.entity';

export abstract class VencimientoRepository {
  abstract guardar(vencimiento: Vencimiento): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Vencimiento | null>;
  /** Los que todavía hay que mirar, del más próximo al más lejano. */
  abstract listarVigentes(): Promise<Vencimiento[]>;
  /**
   * Cuánto de ESE lote sigue en góndola: el stock de su local repartido entre
   * los lotes vigentes del producto, del más nuevo al más viejo (ver
   * `lotes-en-riesgo.ts`). Es lo que se tira si nadie dice otra cosa.
   */
  abstract enRiesgo(id: UniqueEntityId): Promise<number>;
}
