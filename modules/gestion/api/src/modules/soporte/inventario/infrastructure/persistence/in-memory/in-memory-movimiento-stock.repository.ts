import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoStock } from '../../../domain/entities/movimiento-stock.entity';
import { MovimientoStockRepository } from '../../../domain/repositories/movimiento-stock.repository';

/**
 * Implementación en memoria de `MovimientoStockRepository` (el ledger de
 * trazabilidad). Cada movimiento es inmutable: solo se agrega, nunca se edita.
 */
export class InMemoryMovimientoStockRepository
  extends InMemoryRepository<MovimientoStock>
  implements MovimientoStockRepository
{
  async listarPorProducto(
    productoId: UniqueEntityId,
    pagina?: { desde: number; cuantos: number },
  ): Promise<MovimientoStock[]> {
    const delProducto = this.todos().filter((m) => m.productoId.equals(productoId));
    if (pagina === undefined) return delProducto;
    // Con tramo, en el orden del contrato: del más reciente al más antiguo.
    return [...delProducto]
      .reverse()
      .sort((a, b) => b.occurredOn.getTime() - a.occurredOn.getTime())
      .slice(pagina.desde, pagina.desde + pagina.cuantos);
  }

  async existeConReferencia(referenciaId: string): Promise<boolean> {
    return this.todos().some((m) => m.referenciaId === referenciaId);
  }

  async listarPorReferencias(referenciaIds: string[]): Promise<MovimientoStock[]> {
    const buscadas = new Set(referenciaIds);
    return this.todos().filter((m) => m.referenciaId !== null && buscadas.has(m.referenciaId));
  }

  conLocalPorPrefijo(prefijo: string): Promise<Array<{ movimiento: MovimientoStock; local: string | null }>> {
    return Promise.resolve(
      this.todos()
        .filter((m) => m.referenciaId !== null && m.referenciaId.startsWith(prefijo))
        .map((movimiento) => ({ movimiento, local: null })),
    );
  }

  /** Acá no hay locales: todo vive en la misma lista. */
  localDeLaReferencia(_referenciaId: string): Promise<string | null> {
    return Promise.resolve(null);
  }
}
