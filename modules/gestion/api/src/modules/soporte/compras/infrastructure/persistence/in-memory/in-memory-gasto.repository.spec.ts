import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Gasto } from '../../../domain/entities/gasto.entity';
import { MedioPago } from '../../../domain/value-objects/medio-pago.vo';
import { InMemoryGastoRepository } from './in-memory-gasto.repository';

const crearGasto = (categoriaId: string, descripcion: string) =>
  Gasto.crear({
    categoriaId: UniqueEntityId.desde(categoriaId),
    descripcion,
    monto: Money.desdePesos(1000),
    fecha: new Date('2026-01-01'),
    cuentaId: UniqueEntityId.desde('cuenta-1'),
    medioPago: MedioPago.EFECTIVO,
    sucursalId: null,
  });

describe('InMemoryGastoRepository', () => {
  let repo: InMemoryGastoRepository;

  beforeEach(() => {
    repo = new InMemoryGastoRepository();
  });

  it('guarda y recupera por id; null si no existe', async () => {
    const gasto = crearGasto('cat-1', 'Arriendo');
    await repo.guardar(gasto);
    expect((await repo.buscarPorId(gasto.id))?.descripcion).toBe('Arriendo');
    expect(await repo.buscarPorId(UniqueEntityId.desde('otro'))).toBeNull();
  });

  it('listarPorCategoria filtra por categoría', async () => {
    await repo.guardar(crearGasto('cat-1', 'A'));
    await repo.guardar(crearGasto('cat-1', 'B'));
    await repo.guardar(crearGasto('cat-2', 'C'));
    const deUno = await repo.listarPorCategoria(UniqueEntityId.desde('cat-1'));
    expect(deUno.map((g) => g.descripcion).sort()).toEqual(['A', 'B']);
  });
});
