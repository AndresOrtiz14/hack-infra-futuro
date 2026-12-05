import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryMovimientoStockRepository } from '../infrastructure/persistence/in-memory/in-memory-movimiento-stock.repository';
import { MovimientoStock } from '../domain/entities/movimiento-stock.entity';
import {
  ListarMovimientosProductoUseCase,
  MOVIMIENTOS_MAXIMO,
  MOVIMIENTOS_POR_PAGINA,
} from './listar-movimientos-producto.use-case';

/** Un repositorio que anota con qué tramo lo llamaron. */
class QueAnotaElTramo extends InMemoryMovimientoStockRepository {
  pedidos: Array<{ desde: number; cuantos: number } | undefined> = [];

  override listarPorProducto(
    productoId: UniqueEntityId,
    pagina?: { desde: number; cuantos: number },
  ): Promise<MovimientoStock[]> {
    this.pedidos.push(pagina);
    return super.listarPorProducto(productoId, pagina);
  }
}

/** El historial de un producto tiene tope (revisión del 28-11-2026, #118). */
describe('ListarMovimientosProducto · de a tramos', () => {
  let repo: QueAnotaElTramo;

  beforeEach(() => {
    repo = new QueAnotaElTramo();
  });

  const listar = (input: { desde?: number; cuantos?: number } = {}) =>
    new ListarMovimientosProductoUseCase(repo).execute({
      productoId: '55555555-5555-4555-8555-555555555555',
      ...input,
    });

  it('sin decir nada pide el tramo de siempre desde el más reciente', async () => {
    await listar();

    expect(repo.pedidos).toEqual([{ desde: 0, cuantos: MOVIMIENTOS_POR_PAGINA }]);
  });

  it('nunca pide más del máximo, ni menos de uno, ni desde antes del principio', async () => {
    await listar({ cuantos: 100000 });
    await listar({ cuantos: 0, desde: -5 });
    await listar({ cuantos: Number.NaN, desde: Number.NaN });

    expect(repo.pedidos).toEqual([
      { desde: 0, cuantos: MOVIMIENTOS_MAXIMO },
      { desde: 0, cuantos: 1 },
      { desde: 0, cuantos: MOVIMIENTOS_POR_PAGINA },
    ]);
  });

  it('pasa el tramo que pide la pantalla', async () => {
    await listar({ desde: 100, cuantos: 50 });

    expect(repo.pedidos).toEqual([{ desde: 100, cuantos: 50 }]);
  });
});
