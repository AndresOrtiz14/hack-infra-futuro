import { CambiarDondeSeVendeUseCase } from './cambiar-donde-se-vende.use-case';
import { ComoSeReponePort } from './ports/como-se-repone.port';
import { DondeSeVendePort, ProductoEnUnLocal } from './ports/donde-se-vende.port';
import { LocalParaVenderNoDisponibleException, ProductoSinFichaDeStockException } from '../inventario.exceptions';

const CENTRO = '11111111-1111-4111-8111-111111111111';
const NORTE = '22222222-2222-4222-8222-222222222222';

class DondeSeVendeEnMemoria extends DondeSeVendePort {
  apagados = new Set<string>();
  locales(): Promise<ProductoEnUnLocal[]> {
    return Promise.resolve(
      [
        { id: CENTRO, nombre: 'Centro' },
        { id: NORTE, nombre: 'Norte' },
      ].map((l) => ({ sucursalId: l.id, nombre: l.nombre, seVende: !this.apagados.has(l.id), cantidad: 4 })),
    );
  }
  cambiar(_productoId: string, sucursalId: string, seVende: boolean): Promise<void> {
    if (seVende) this.apagados.delete(sucursalId);
    else this.apagados.add(sucursalId);
    return Promise.resolve();
  }
  apagadosEn(): Promise<Set<string>> {
    return Promise.resolve(new Set());
  }
}

const cocina = (laArma: boolean): ComoSeReponePort =>
  ({ loArmaLaCocina: () => Promise.resolve(laArma), minimoParaAvisar: () => Promise.resolve(0) }) as ComoSeReponePort;

describe('CambiarDondeSeVendeUseCase', () => {
  it('apaga el producto en un local y lo vuelve a prender, diciendo en cuál', async () => {
    const donde = new DondeSeVendeEnMemoria();
    const cambiar = new CambiarDondeSeVendeUseCase(donde, cocina(false));

    expect(await cambiar.execute({ productoId: 'p', sucursalId: NORTE, seVende: false })).toEqual({
      local: 'Norte',
      seVende: false,
    });
    expect([...donde.apagados]).toEqual([NORTE]);

    await cambiar.execute({ productoId: 'p', sucursalId: NORTE, seVende: true });
    expect(donde.apagados.size).toBe(0);
  });

  it('no en un local que no es un local abierto del negocio', async () => {
    const cambiar = new CambiarDondeSeVendeUseCase(new DondeSeVendeEnMemoria(), cocina(false));
    await expect(
      cambiar.execute({ productoId: 'p', sucursalId: '33333333-3333-4333-8333-333333333333', seVende: false }),
    ).rejects.toThrow(LocalParaVenderNoDisponibleException);
  });

  it('no a lo que arma la cocina, que no lleva ficha de stock', async () => {
    const cambiar = new CambiarDondeSeVendeUseCase(new DondeSeVendeEnMemoria(), cocina(true));
    await expect(cambiar.execute({ productoId: 'p', sucursalId: NORTE, seVende: false })).rejects.toThrow(
      ProductoSinFichaDeStockException,
    );
  });
});
