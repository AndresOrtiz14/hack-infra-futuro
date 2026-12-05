import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Cliente } from '../../../domain/entities/cliente.entity';
import { InMemoryClienteRepository } from './in-memory-cliente.repository';

describe('InMemoryClienteRepository', () => {
  let repo: InMemoryClienteRepository;

  beforeEach(() => {
    repo = new InMemoryClienteRepository();
  });

  it('guarda y recupera por id; null si no existe', async () => {
    const cliente = Cliente.crear({ nombre: 'Lila' });
    await repo.guardar(cliente);
    expect((await repo.buscarPorId(cliente.id))?.nombre).toBe('Lila');
    expect(await repo.buscarPorId(UniqueEntityId.desde('otro'))).toBeNull();
  });

  describe('buscarPorRut / existeRut (RN-06)', () => {
    it('encuentra por RUT e informa existencia', async () => {
      await repo.guardar(Cliente.crear({ nombre: 'Sur', rut: Rut.crear('76.123.456-0') }));
      expect((await repo.buscarPorRut(Rut.crear('76.123.456-0')))?.nombre).toBe('Sur');
      expect(await repo.existeRut(Rut.crear('76.123.456-0'))).toBe(true);
      expect(await repo.existeRut(Rut.crear('12.345.678-5'))).toBe(false);
    });

    it('ignora a los clientes sin RUT', async () => {
      await repo.guardar(Cliente.crear({ nombre: 'Sin rut' }));
      expect(await repo.buscarPorRut(Rut.crear('76.123.456-0'))).toBeNull();
    });
  });

  it('buscarConsumidorFinal devuelve la contraparte sembrada (RN-07)', async () => {
    await repo.guardar(Cliente.crear({ nombre: 'Normal' }));
    expect(await repo.buscarConsumidorFinal()).toBeNull();
    await repo.guardar(Cliente.crearConsumidorFinal());
    expect((await repo.buscarConsumidorFinal())?.esConsumidorFinal).toBe(true);
  });
});
