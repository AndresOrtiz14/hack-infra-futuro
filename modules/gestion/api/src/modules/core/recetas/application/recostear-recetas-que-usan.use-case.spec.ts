import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Receta } from '../domain/entities/receta.entity';
import { RecetaRepository } from '../domain/repositories/receta.repository';
import { PlatoDelCatalogo, PlatoDelCatalogoPort } from './ports/plato-del-catalogo.port';
import { CostoDelProductoPort } from './ports/costo-del-producto.port';
import { RecostearRecetasQueUsanUseCase } from './recostear-recetas-que-usan.use-case';

const HARINA = '0b6c1c3e-5555-4000-8000-000000000001';
const MASA = '0b6c1c3e-5555-4000-8000-000000000002';
const PAN = '0b6c1c3e-5555-4000-8000-000000000003';
const SAL = '0b6c1c3e-5555-4000-8000-000000000004';

class RecetasEnMemoria extends RecetaRepository {
  readonly porPlato = new Map<string, Receta>();
  guardar(receta: Receta): Promise<void> {
    this.porPlato.set(receta.platoId.toString(), receta);
    return Promise.resolve();
  }
  buscarPorPlato(platoId: UniqueEntityId): Promise<Receta | null> {
    return Promise.resolve(this.porPlato.get(platoId.toString()) ?? null);
  }
  eliminarDePlato(platoId: UniqueEntityId): Promise<void> {
    this.porPlato.delete(platoId.toString());
    return Promise.resolve();
  }
  listarPlatosConReceta(): Promise<UniqueEntityId[]> {
    return Promise.resolve([...this.porPlato.values()].map((r) => r.platoId));
  }
  listarInsumosUsados(): Promise<UniqueEntityId[]> {
    return Promise.resolve([]);
  }
  platosQueUsan(insumoIds: UniqueEntityId[]): Promise<UniqueEntityId[]> {
    const buscados = new Set(insumoIds.map((id) => id.toString()));
    return Promise.resolve(
      [...this.porPlato.values()]
        .filter((r) => r.insumos.some((i) => buscados.has(i.insumoId.toString())))
        .map((r) => r.platoId),
    );
  }
}

/** El catálogo con sus costos, y la ficha que se escribe cuando la receta los cambia. */
class CatalogoEnMemoria extends PlatoDelCatalogoPort {
  constructor(readonly productos: Map<string, PlatoDelCatalogo>) {
    super();
  }
  consultar(ids: string[]): Promise<PlatoDelCatalogo[]> {
    return Promise.resolve(ids.flatMap((id) => (this.productos.has(id) ? [{ ...this.productos.get(id)! }] : [])));
  }
}

const producto = (id: string, costo: number | null): PlatoDelCatalogo => ({
  id,
  nombre: id,
  precio: 2500,
  activo: true,
  tasaIva: '19',
  costo,
  unidad: 'kg',
  sePrepara: false,
});

describe('RecostearRecetasQueUsanUseCase: sube la harina, sube el pan', () => {
  let recetas: RecetasEnMemoria;
  let catalogo: CatalogoEnMemoria;
  let fijar: jest.Mock;
  let recostear: RecostearRecetasQueUsanUseCase;

  beforeEach(() => {
    recetas = new RecetasEnMemoria();
    catalogo = new CatalogoEnMemoria(
      new Map([
        [HARINA, producto(HARINA, 800)],
        [SAL, producto(SAL, 200)],
        [MASA, producto(MASA, 300)],
        [PAN, producto(PAN, 330)],
      ]),
    );
    fijar = jest.fn((productoId: string, costo: number) => {
      catalogo.productos.set(productoId, { ...catalogo.productos.get(productoId)!, costo });
      return Promise.resolve();
    });
    const costos: CostoDelProductoPort = { fijarCostoPorReceta: fijar };
    recostear = new RecostearRecetasQueUsanUseCase(recetas, catalogo, costos);
  });

  it('el producto cuya receta lleva el insumo queda con el costo de hoy', async () => {
    // Medio kilo de harina a $800 (antes a $600): el pan pasa de $300 a $400.
    await recetas.guardar(Receta.crear({ platoId: PAN, insumos: [{ insumoId: HARINA, cantidad: 0.5 }] }));

    expect(await recostear.execute(HARINA)).toEqual([PAN]);
    expect(fijar).toHaveBeenCalledWith(PAN, 400);
  });

  it('baja por las sub recetas: la harina mueve la masa madre, y la masa madre el pan', async () => {
    await recetas.guardar(Receta.crear({ platoId: MASA, insumos: [{ insumoId: HARINA, cantidad: 0.5 }] }));
    await recetas.guardar(
      Receta.crear({ platoId: PAN, insumos: [{ insumoId: MASA, cantidad: 1 }, { insumoId: SAL, cantidad: 0.1 }] }),
    );

    expect(await recostear.execute(HARINA)).toEqual([MASA, PAN]);
    // La masa queda en $400, y el pan en $400 + $20 de sal.
    expect(fijar).toHaveBeenNthCalledWith(1, MASA, 400);
    expect(fijar).toHaveBeenNthCalledWith(2, PAN, 420);
  });

  it('si el costo calculado es el mismo que tiene la ficha, no escribe nada', async () => {
    await recetas.guardar(Receta.crear({ platoId: PAN, insumos: [{ insumoId: HARINA, cantidad: 0.5 }] }));
    catalogo.productos.set(PAN, producto(PAN, 400));

    expect(await recostear.execute(HARINA)).toEqual([]);
    expect(fijar).not.toHaveBeenCalled();
  });

  it('con un insumo sin costo no escribe un costo a medias', async () => {
    catalogo.productos.set(SAL, producto(SAL, null));
    await recetas.guardar(
      Receta.crear({ platoId: PAN, insumos: [{ insumoId: HARINA, cantidad: 0.5 }, { insumoId: SAL, cantidad: 0.1 }] }),
    );

    expect(await recostear.execute(HARINA)).toEqual([]);
    expect(fijar).not.toHaveBeenCalled();
  });

  it('una receta circular no da vueltas para siempre: cada producto se mira una vez', async () => {
    await recetas.guardar(Receta.crear({ platoId: MASA, insumos: [{ insumoId: HARINA, cantidad: 0.5 }, { insumoId: PAN, cantidad: 0.1 }] }));
    await recetas.guardar(Receta.crear({ platoId: PAN, insumos: [{ insumoId: MASA, cantidad: 1 }] }));

    await recostear.execute(HARINA);

    expect(fijar.mock.calls.map(([id]) => id as string)).toEqual([MASA, PAN]);
  });
});
