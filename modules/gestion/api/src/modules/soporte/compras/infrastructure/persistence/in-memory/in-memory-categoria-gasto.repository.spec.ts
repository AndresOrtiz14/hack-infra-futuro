import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CategoriaGasto } from '../../../domain/entities/categoria-gasto.entity';
import { InMemoryCategoriaGastoRepository } from './in-memory-categoria-gasto.repository';

describe('InMemoryCategoriaGastoRepository', () => {
  let repo: InMemoryCategoriaGastoRepository;

  beforeEach(() => {
    repo = new InMemoryCategoriaGastoRepository();
  });

  it('guarda y recupera por id; null si no existe', async () => {
    const categoria = CategoriaGasto.crear({ nombre: 'Arriendo' });
    await repo.guardar(categoria);
    expect((await repo.buscarPorId(categoria.id))?.nombre).toBe('Arriendo');
    expect(await repo.buscarPorId(UniqueEntityId.desde('otro'))).toBeNull();
  });

  describe('existeNombre (RN-17)', () => {
    it('compara sin distinguir mayúsculas ni espacios de borde', async () => {
      await repo.guardar(CategoriaGasto.crear({ nombre: 'Arriendo' }));
      expect(await repo.existeNombre('  arriendo  ')).toBe(true);
      expect(await repo.existeNombre('ARRIENDO')).toBe(true);
      expect(await repo.existeNombre('Sueldos')).toBe(false);
    });
  });

  it('listarActivas excluye a las desactivadas', async () => {
    const activa = CategoriaGasto.crear({ nombre: 'Activa' });
    const inactiva = CategoriaGasto.crear({ nombre: 'Inactiva' });
    inactiva.desactivar();
    await repo.guardar(activa);
    await repo.guardar(inactiva);
    const activas = await repo.listarActivas();
    expect(activas).toHaveLength(1);
    expect(activas[0].nombre).toBe('Activa');
  });
});
