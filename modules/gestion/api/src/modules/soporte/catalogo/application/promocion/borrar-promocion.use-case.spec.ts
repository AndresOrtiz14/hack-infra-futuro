import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Promocion } from '../../domain/entities/promocion.entity';
import { BorrarPromocionUseCase, PromocionNoEncontradaException } from './promocion.use-cases';

/**
 * Revisión del front del 15-09: una promo mal cargada solo se apagaba y se
 * acumulaba en la lista. La que se escribió mal no vuelve nunca.
 */
describe('BorrarPromocion', () => {
  function repo(promocion: Promocion | null) {
    return {
      buscarPorId: jest.fn((): Promise<Promocion | null> => Promise.resolve(promocion)),
      borrar: jest.fn((): Promise<void> => Promise.resolve()),
    };
  }

  const promo = () =>
    Promocion.crear({
      productoId: UniqueEntityId.crear().toString(),
      nombre: 'Llevando 3, $1.000',
      tipo: 'llevando',
      cantidad: 3,
      precio: 1000,
    });

  it('saca la promo de la lista', async () => {
    const promocion = promo();
    const promociones = repo(promocion);

    await new BorrarPromocionUseCase(promociones as never).execute({ id: promocion.id.toString() });

    expect(promociones.borrar).toHaveBeenCalledWith(promocion.id);
  });

  it('avisa si ya no está en vez de hacer como que la borró', async () => {
    const promociones = repo(null);

    await expect(
      new BorrarPromocionUseCase(promociones as never).execute({
        id: '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f',
      }),
    ).rejects.toThrow(PromocionNoEncontradaException);
    expect(promociones.borrar).not.toHaveBeenCalled();
  });
});
