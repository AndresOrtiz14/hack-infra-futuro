import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RecetaRepository } from '../domain/repositories/receta.repository';
import { Receta } from '../domain/entities/receta.entity';
import { DefinirRecetaUseCase } from './definir-receta.use-case';
import { PlatoDelCatalogo, PlatoDelCatalogoPort } from './ports/plato-del-catalogo.port';
import { CostoDelProductoPort } from './ports/costo-del-producto.port';
import { RecetaConUnidadQueNoCalzaException } from '../recetas.exceptions';

const PAN = '11111111-1111-4111-8111-111111111111';
const HARINA = '22222222-2222-4222-8222-222222222222';
const MANTECA = '33333333-3333-4333-8333-333333333333';
const LEVADURA = '44444444-4444-4444-8444-444444444444';

class InMemoryRecetaRepository extends RecetaRepository {
  readonly guardadas = new Map<string, Receta>();
  guardar(receta: Receta): Promise<void> {
    this.guardadas.set(receta.platoId.toString(), receta);
    return Promise.resolve();
  }
  buscarPorPlato(platoId: UniqueEntityId): Promise<Receta | null> {
    return Promise.resolve(this.guardadas.get(platoId.toString()) ?? null);
  }
  eliminarDePlato(platoId: UniqueEntityId): Promise<void> {
    this.guardadas.delete(platoId.toString());
    return Promise.resolve();
  }
  listarPlatosConReceta(): Promise<UniqueEntityId[]> {
    return Promise.resolve([...this.guardadas.keys()].map((id) => UniqueEntityId.desde(id)));
  }
  listarInsumosUsados(): Promise<UniqueEntityId[]> {
    const ids = new Set([...this.guardadas.values()].flatMap((r) => r.insumos.map((i) => i.insumoId.toString())));
    return Promise.resolve([...ids].map((id) => UniqueEntityId.desde(id)));
  }
  platosQueUsan(insumoIds: UniqueEntityId[]): Promise<UniqueEntityId[]> {
    const buscados = new Set(insumoIds.map((id) => id.toString()));
    return Promise.resolve(
      [...this.guardadas.values()]
        .filter((r) => r.insumos.some((i) => buscados.has(i.insumoId.toString())))
        .map((r) => r.platoId),
    );
  }
}

const producto = (
  p: Partial<PlatoDelCatalogo> & { id: string; nombre: string },
): PlatoDelCatalogo => ({
  precio: 0,
  activo: true,
  tasaIva: '19',
  costo: null,
  unidad: 'un',
  sePrepara: false,
  ...p,
});

class CatalogoDePrueba implements PlatoDelCatalogoPort {
  constructor(private readonly productos: PlatoDelCatalogo[]) {}
  consultar(ids: string[]): Promise<PlatoDelCatalogo[]> {
    return Promise.resolve(this.productos.filter((p) => ids.includes(p.id)));
  }
}

class CostosDePrueba implements CostoDelProductoPort {
  readonly fijados: Array<{ productoId: string; costo: number }> = [];
  fijarCostoPorReceta(productoId: string, costo: number): Promise<void> {
    this.fijados.push({ productoId, costo });
    return Promise.resolve();
  }
}

/**
 * Auditoría del 19-10: las unidades se revisaban recién al vender o al producir,
 * y el costo de la receta no llegaba a la ficha. La panadería lo necesita para
 * saber cuánto le cuesta el kilo de pan.
 */
describe('Guardar una receta', () => {
  const catalogo = new CatalogoDePrueba([
    producto({ id: PAN, nombre: 'Pan amasado', precio: 2500, unidad: 'kg', sePrepara: true }),
    producto({ id: HARINA, nombre: 'Harina', costo: 900, unidad: 'kg' }),
    producto({ id: MANTECA, nombre: 'Manteca', costo: 4000, unidad: 'kgs' }),
    producto({ id: LEVADURA, nombre: 'Levadura', costo: null, unidad: 'kg' }),
  ]);

  it('no se guarda con una unidad que no se puede pasar a la del insumo, y dice cuál', async () => {
    const recetas = new InMemoryRecetaRepository();
    const definir = new DefinirRecetaUseCase(recetas, catalogo, new CostosDePrueba());

    const guardar = definir.execute({
      platoId: PAN,
      insumos: [{ insumoId: HARINA, cantidad: 700, unidad: 'ml' }],
    });

    await expect(guardar).rejects.toThrow(RecetaConUnidadQueNoCalzaException);
    await expect(guardar).rejects.toThrow(/Harina/);
    expect(recetas.guardadas.size).toBe(0);
  });

  it('"1 bolsa" de un insumo que se lleva en kilos no se toma como 1 kilo', async () => {
    const definir = new DefinirRecetaUseCase(
      new InMemoryRecetaRepository(),
      catalogo,
      new CostosDePrueba(),
    );
    await expect(
      definir.execute({
        platoId: PAN,
        insumos: [{ insumoId: HARINA, cantidad: 1, unidad: 'bolsa' }],
      }),
    ).rejects.toThrow(/No sé cuánto es "bolsa"/);
  });

  it('con todo en orden se guarda y el costo del kilo de pan queda escrito en su ficha', async () => {
    const costos = new CostosDePrueba();
    const recetas = new InMemoryRecetaRepository();
    const definir = new DefinirRecetaUseCase(recetas, catalogo, costos);

    const resultado = await definir.execute({
      platoId: PAN,
      insumos: [
        { insumoId: HARINA, cantidad: 700, unidad: 'g' },
        { insumoId: MANTECA, cantidad: 100, unidad: 'grs' },
      ],
    });

    // 0,7 kg × 900 + 0,1 kg × 4.000 = 630 + 400
    expect(resultado.costo).toBe(1030);
    expect(costos.fijados).toEqual([{ productoId: PAN, costo: 1030 }]);
    expect(recetas.guardadas.has(PAN)).toBe(true);
  });

  it('con un insumo sin costo se guarda, pero no escribe un costo a medias', async () => {
    const costos = new CostosDePrueba();
    const recetas = new InMemoryRecetaRepository();
    const definir = new DefinirRecetaUseCase(recetas, catalogo, costos);

    const resultado = await definir.execute({
      platoId: PAN,
      insumos: [
        { insumoId: HARINA, cantidad: 700, unidad: 'g' },
        { insumoId: LEVADURA, cantidad: 10, unidad: 'g' },
      ],
    });

    expect(resultado.costo).toBeNull();
    expect(costos.fijados).toEqual([]);
    expect(recetas.guardadas.has(PAN)).toBe(true);
  });
});
