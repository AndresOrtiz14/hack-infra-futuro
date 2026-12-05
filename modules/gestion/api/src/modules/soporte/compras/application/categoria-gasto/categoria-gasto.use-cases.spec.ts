import { InMemoryCategoriaGastoRepository } from '../../infrastructure/persistence/in-memory/in-memory-categoria-gasto.repository';
import {
  CategoriaGastoYaInactivaException,
  CategoriaGastoYaActivaException,
  NombreCategoriaGastoDuplicadoException,
  CategoriaGastoNoEncontradaException,
} from '../../compras.exceptions';
import { CrearCategoriaGastoUseCase } from './crear-categoria-gasto.use-case';
import { RenombrarCategoriaGastoUseCase } from './renombrar-categoria-gasto.use-case';
import { DesactivarCategoriaGastoUseCase } from './desactivar-categoria-gasto.use-case';
import { ActivarCategoriaGastoUseCase } from './activar-categoria-gasto.use-case';
import { ListarCategoriasActivasUseCase } from './listar-categorias-activas.use-case';

describe('CategoriaGasto · casos de uso', () => {
  let repo: InMemoryCategoriaGastoRepository;

  beforeEach(() => {
    repo = new InMemoryCategoriaGastoRepository();
  });

  describe('CrearCategoriaGasto', () => {
    it('crea la categoría y la deja disponible', async () => {
      const { id } = await new CrearCategoriaGastoUseCase(repo).execute({ nombre: 'Arriendo' });
      const activas = await new ListarCategoriasActivasUseCase(repo).execute();
      expect(activas).toEqual([{ id, nombre: 'Arriendo', activa: true }]);
    });

    it('RN-17: rechaza nombre duplicado sin distinguir mayúsculas', async () => {
      const uc = new CrearCategoriaGastoUseCase(repo);
      await uc.execute({ nombre: 'Arriendo' });
      await expect(uc.execute({ nombre: '  arriendo  ' })).rejects.toThrow(
        NombreCategoriaGastoDuplicadoException,
      );
    });
  });

  describe('RenombrarCategoriaGasto', () => {
    it('renombra a un nombre libre', async () => {
      const { id } = await new CrearCategoriaGastoUseCase(repo).execute({ nombre: 'Sueldos' });
      await new RenombrarCategoriaGastoUseCase(repo).execute({ id, nuevoNombre: 'Remuneraciones' });
      const activas = await new ListarCategoriasActivasUseCase(repo).execute();
      expect(activas[0].nombre).toBe('Remuneraciones');
    });

    it('RN-17: permite renombrar a sí misma cambiando mayúsculas', async () => {
      const { id } = await new CrearCategoriaGastoUseCase(repo).execute({ nombre: 'Arriendo' });
      await expect(
        new RenombrarCategoriaGastoUseCase(repo).execute({ id, nuevoNombre: 'arriendo' }),
      ).resolves.toBeUndefined();
    });

    it('RN-17: rechaza renombrar a un nombre ya usado por otra', async () => {
      const crear = new CrearCategoriaGastoUseCase(repo);
      const { id } = await crear.execute({ nombre: 'Sueldos' });
      await crear.execute({ nombre: 'Arriendo' });
      await expect(
        new RenombrarCategoriaGastoUseCase(repo).execute({ id, nuevoNombre: 'Arriendo' }),
      ).rejects.toThrow(NombreCategoriaGastoDuplicadoException);
    });

    it('lanza si la categoría no existe', async () => {
      await expect(
        new RenombrarCategoriaGastoUseCase(repo).execute({ id: 'no-existe', nuevoNombre: 'X' }),
      ).rejects.toThrow(CategoriaGastoNoEncontradaException);
    });
  });

  describe('Desactivar / Activar', () => {
    it('RN-18: desactivar la saca de las activas y activar la reincorpora', async () => {
      const { id } = await new CrearCategoriaGastoUseCase(repo).execute({ nombre: 'Varios' });
      await new DesactivarCategoriaGastoUseCase(repo).execute({ id });
      expect(await new ListarCategoriasActivasUseCase(repo).execute()).toHaveLength(0);
      await new ActivarCategoriaGastoUseCase(repo).execute({ id });
      expect(await new ListarCategoriasActivasUseCase(repo).execute()).toHaveLength(1);
    });

    it('RN-18: desactivar dos veces lanza', async () => {
      const { id } = await new CrearCategoriaGastoUseCase(repo).execute({ nombre: 'Varios' });
      const uc = new DesactivarCategoriaGastoUseCase(repo);
      await uc.execute({ id });
      await expect(uc.execute({ id })).rejects.toThrow(CategoriaGastoYaInactivaException);
    });

    it('RN-18: activar una ya activa lanza', async () => {
      const { id } = await new CrearCategoriaGastoUseCase(repo).execute({ nombre: 'Varios' });
      await expect(
        new ActivarCategoriaGastoUseCase(repo).execute({ id }),
      ).rejects.toThrow(CategoriaGastoYaActivaException);
    });

    it('lanza si la categoría no existe', async () => {
      await expect(
        new DesactivarCategoriaGastoUseCase(repo).execute({ id: 'no-existe' }),
      ).rejects.toThrow(CategoriaGastoNoEncontradaException);
    });
  });
});
