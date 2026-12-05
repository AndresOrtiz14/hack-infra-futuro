import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { CatalogoPlatoAdapter } from './catalogo-plato.adapter';

const PAN = '0b6c1c3e-2222-4000-8000-000000000001';

describe('CatalogoPlatoAdapter: trae solo los productos que se piden', () => {
  const listarTodos = jest.fn();
  const buscarPorIds = jest.fn();
  const productos = { listarTodos, buscarPorIds } as unknown as ProductoRepository;

  beforeEach(() => {
    listarTodos.mockReset().mockRejectedValue(new Error('no debería leer el catálogo entero'));
    buscarPorIds.mockReset().mockResolvedValue([]);
  });

  it('pregunta por esos ids y no lee el catálogo entero', async () => {
    await new CatalogoPlatoAdapter(productos).consultar([PAN, PAN]);

    expect(listarTodos).not.toHaveBeenCalled();
    expect(buscarPorIds).toHaveBeenCalledWith([UniqueEntityId.desde(PAN)]);
  });

  it('lo que no tiene forma de id no llega a la base: simplemente no existe', async () => {
    expect(await new CatalogoPlatoAdapter(productos).consultar(['no-es-un-id'])).toEqual([]);
    expect(buscarPorIds).not.toHaveBeenCalled();
  });
});
