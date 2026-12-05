import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Remito } from '../../../domain/entities/remito.entity';
import { ItemRemito } from '../../../domain/entities/item-remito.entity';
import { InMemoryRemitoRepository } from './in-memory-remito.repository';

const remitoEmitido = (numero: number) => {
  const remito = Remito.crear({
    clienteId: UniqueEntityId.desde('c1'),
    fecha: new Date('2026-01-01'),
    items: [ItemRemito.crear({ descripcion: 'Caja', cantidad: 1 })],
  });
  remito.emitir(numero);
  return remito;
};

describe('InMemoryRemitoRepository', () => {
  let repo: InMemoryRemitoRepository;

  beforeEach(() => {
    repo = new InMemoryRemitoRepository();
  });

  it('proximoNumero arranca en 1 y avanza sobre el máximo emitido', async () => {
    expect(await repo.proximoNumero()).toBe(1);
    await repo.guardar(remitoEmitido(1));
    await repo.guardar(remitoEmitido(2));
    expect(await repo.proximoNumero()).toBe(3);
  });

  it('pendientesDeFacturar devuelve solo emitidos', async () => {
    await repo.guardar(remitoEmitido(1));
    const borrador = Remito.crear({ clienteId: UniqueEntityId.desde('c1'), fecha: new Date() });
    await repo.guardar(borrador);
    const pendientes = await repo.pendientesDeFacturar();
    expect(pendientes).toHaveLength(1);
    expect(pendientes[0].estado.esEmitido()).toBe(true);
  });
});
