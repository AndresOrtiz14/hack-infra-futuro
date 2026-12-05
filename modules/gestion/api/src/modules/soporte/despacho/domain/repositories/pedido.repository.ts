import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Pedido } from '../entities/pedido.entity';

/** Puerto de persistencia de `Pedido`. Todo filtra por tenant y local activos. */
export abstract class PedidoRepository {
  abstract guardar(pedido: Pedido): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Pedido | null>;
  /** Los que todavía hay que entregar, del día más cercano al más lejano. */
  abstract listarPendientes(): Promise<Pedido[]>;
}
