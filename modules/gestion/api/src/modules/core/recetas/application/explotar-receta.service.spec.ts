import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Receta } from '../domain/entities/receta.entity';
import { RecetaRepository } from '../domain/repositories/receta.repository';
import { PlatoDelCatalogo, PlatoDelCatalogoPort } from './ports/plato-del-catalogo.port';
import { ExplotarRecetaService } from './explotar-receta.service';

/**
 * Fakes mínimos: la receta vive en un mapa y el catálogo en otro. El servicio
 * es puro cálculo, así que no hay nada más que doblar.
 */
class RecetasFake extends RecetaRepository {
  private readonly porPlato = new Map<string, Receta>();

  async guardar(receta: Receta): Promise<void> {
    this.porPlato.set(receta.platoId.toString(), receta);
  }
  async buscarPorPlato(platoId: UniqueEntityId): Promise<Receta | null> {
    return this.porPlato.get(platoId.toString()) ?? null;
  }
  async eliminarDePlato(platoId: UniqueEntityId): Promise<void> {
    this.porPlato.delete(platoId.toString());
  }
  async listarPlatosConReceta(): Promise<UniqueEntityId[]> {
    return [...this.porPlato.keys()].map((id) => UniqueEntityId.desde(id));
  }
  listarInsumosUsados(): Promise<UniqueEntityId[]> {
    return Promise.resolve([]);
  }
  platosQueUsan(): Promise<UniqueEntityId[]> {
    return Promise.resolve([]);
  }
}

class CatalogoFake extends PlatoDelCatalogoPort {
  constructor(private readonly productos: PlatoDelCatalogo[]) {
    super();
  }
  async consultar(productoIds: string[]): Promise<PlatoDelCatalogo[]> {
    const buscados = new Set(productoIds);
    return this.productos.filter((p) => buscados.has(p.id));
  }
}

const producto = (id: string, unidad: string, sePrepara = false): PlatoDelCatalogo => ({
  id,
  nombre: id,
  precio: 1000,
  activo: true,
  tasaIva: '19',
  costo: null,
  unidad,
  sePrepara,
});

const PLATO = '00000000-0000-4000-8000-00000000p001';

describe('ExplotarRecetaService · el redondeo a tres decimales', () => {
  it('un insumo minúsculo explota a 0,000: el renglón queda en cero y es el LLAMADOR quien lo saltea', async () => {
    // La pizca: 0,3 g de azafrán con el stock en kilos = 0,0003 kg, que a tres
    // decimales redondea a 0. Este spec deja escrito el comportamiento del que
    // depende el salteo del adapter: el explotador NO filtra el cero, lo
    // devuelve tal cual, y quien lo aplique sin mirar revienta contra el
    // dominio (`validarDelta` rechaza cantidad <= 0). Es el renglón que
    // descuadraba el depósito EN CADA PLATO cuando el descuento era insumo por
    // insumo.
    const recetas = new RecetasFake();
    await recetas.guardar(
      Receta.crear({
        platoId: PLATO,
        insumos: [
          { insumoId: 'harina', cantidad: 500, unidad: 'g' },
          { insumoId: 'azafran', cantidad: 0.3, unidad: 'g' },
        ],
      }),
    );
    const catalogo = new CatalogoFake([producto('harina', 'kg'), producto('azafran', 'kg')]);

    const salidas = await new ExplotarRecetaService(recetas, catalogo).explotar(PLATO, 1);

    const azafran = salidas.find((s) => s.insumoId === 'azafran');
    const harina = salidas.find((s) => s.insumoId === 'harina');
    expect(azafran).toEqual({ insumoId: 'azafran', cantidad: 0 });
    expect(harina).toEqual({ insumoId: 'harina', cantidad: 0.5 });
  });

  it('la cantidad que NO redondea a cero sale con sus tres decimales', async () => {
    const recetas = new RecetasFake();
    await recetas.guardar(
      Receta.crear({
        platoId: PLATO,
        insumos: [{ insumoId: 'carne', cantidad: 300, unidad: 'g' }],
      }),
    );
    const catalogo = new CatalogoFake([producto('carne', 'kg')]);

    const salidas = await new ExplotarRecetaService(recetas, catalogo).explotar(PLATO, 3);

    expect(salidas).toEqual([{ insumoId: 'carne', cantidad: 0.9 }]);
  });

  it('la sub receta baja hasta la mercadería de verdad y acumula por insumo', async () => {
    const recetas = new RecetasFake();
    await recetas.guardar(
      Receta.crear({
        platoId: PLATO,
        insumos: [
          { insumoId: 'salsa', cantidad: 200, unidad: 'g' },
          { insumoId: 'tomate', cantidad: 100, unidad: 'g' },
        ],
      }),
    );
    await recetas.guardar(
      // La salsa: por 1 kg de salsa, 1 kg de tomate.
      Receta.crear({
        platoId: 'salsa',
        insumos: [{ insumoId: 'tomate', cantidad: 1, unidad: 'kg' }],
      }),
    );
    const catalogo = new CatalogoFake([
      producto('salsa', 'kg', true), // la arma la cocina: se explota, no se descuenta
      producto('tomate', 'kg'),
    ]);

    const salidas = await new ExplotarRecetaService(recetas, catalogo).explotar(PLATO, 1);

    // 0,2 kg por la salsa + 0,1 kg directo = 0,3 kg de tomate, en un renglón.
    expect(salidas).toEqual([{ insumoId: 'tomate', cantidad: 0.3 }]);
  });
});
