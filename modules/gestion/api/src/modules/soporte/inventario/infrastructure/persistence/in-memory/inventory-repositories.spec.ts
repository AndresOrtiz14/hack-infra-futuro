import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { StockProducto } from '../../../domain/entities/stock-producto.entity';
import { MotivoMovimiento } from '../../../domain/value-objects/motivo-movimiento.vo';
import { InMemoryStockRepository } from './in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from './in-memory-movimiento-stock.repository';

describe('InMemoryStockRepository', () => {
  let repo: InMemoryStockRepository;

  beforeEach(() => {
    repo = new InMemoryStockRepository();
  });

  it('buscarPorProducto encuentra el stock del producto; null si no hay', async () => {
    const stock = StockProducto.crear({ productoId: UniqueEntityId.desde('p1'), cantidadInicial: 5 });
    await repo.guardar(stock);
    expect((await repo.buscarPorProducto(UniqueEntityId.desde('p1')))?.cantidad).toBe(5);
    expect(await repo.buscarPorProducto(UniqueEntityId.desde('p2'))).toBeNull();
  });

  it('listarBajoMinimo devuelve solo los que están en o bajo el mínimo', async () => {
    const bajo = StockProducto.crear({ productoId: UniqueEntityId.desde('p1'), cantidadInicial: 3, stockMinimo: 5 });
    const ok = StockProducto.crear({ productoId: UniqueEntityId.desde('p2'), cantidadInicial: 10, stockMinimo: 5 });
    await repo.guardar(bajo);
    await repo.guardar(ok);
    const bajos = await repo.listarBajoMinimo();
    expect(bajos).toHaveLength(1);
    expect(bajos[0].productoId.toString()).toBe('p1');
  });
});

describe('InMemoryMovimientoStockRepository', () => {
  it('listarPorProducto filtra por producto', async () => {
    const repo = new InMemoryMovimientoStockRepository();
    const stock = StockProducto.crear({ productoId: UniqueEntityId.desde('p1') });
    const mov = stock.registrarEntrada(4, MotivoMovimiento.COMPRA);
    await repo.guardar(mov);
    expect(await repo.listarPorProducto(UniqueEntityId.desde('p1'))).toHaveLength(1);
    expect(await repo.listarPorProducto(UniqueEntityId.desde('p2'))).toHaveLength(0);
  });
});
