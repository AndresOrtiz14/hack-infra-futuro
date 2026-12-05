import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RecetaRepository } from '../domain/repositories/receta.repository';
import { ListarInsumosDeRecetasUseCase } from './listar-insumos-de-recetas.use-case';

const HARINA = '0b6c1c3e-3333-4000-8000-000000000001';
const MASA = '0b6c1c3e-3333-4000-8000-000000000002';

describe('ListarInsumosDeRecetasUseCase: lo que se compra para producir', () => {
  it('devuelve los insumos sin receta propia: la masa madre que se prepara no es insumo de compra', async () => {
    const recetas = {
      listarPlatosConReceta: jest.fn().mockResolvedValue([UniqueEntityId.desde(MASA)]),
      listarInsumosUsados: jest.fn().mockResolvedValue([UniqueEntityId.desde(HARINA), UniqueEntityId.desde(MASA)]),
    } as unknown as RecetaRepository;

    expect(await new ListarInsumosDeRecetasUseCase(recetas).execute()).toEqual([HARINA]);
  });
});
