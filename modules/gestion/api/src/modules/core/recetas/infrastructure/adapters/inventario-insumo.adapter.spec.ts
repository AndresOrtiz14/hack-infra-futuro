import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { ErrorDefinitivoDeEvento } from '@shared/infrastructure/outbox/error-definitivo-de-evento';
import { StockProducto } from '@modules/inventario/domain/entities/stock-producto.entity';
import { InMemoryStockRepository } from '@modules/inventario/infrastructure/persistence/in-memory/in-memory-stock.repository';
import { RegistrarSalidasStockUseCase } from '@modules/inventario/application/registrar-salidas-stock.use-case';
import { InventarioInsumoAdapter } from './inventario-insumo.adapter';

describe('InventarioInsumoAdapter · el descuento de la receta es todo o nada', () => {
  let stocks: InMemoryStockRepository;
  let adapter: InventarioInsumoAdapter;

  const abrirFicha = async (productoId: string, cantidad: number) => {
    const stock = StockProducto.crear({
      productoId: UniqueEntityId.desde(productoId),
      cantidadInicial: cantidad,
    });
    await stocks.guardar(stock);
  };

  const saldoDe = async (productoId: string) =>
    (await stocks.buscarPorProducto(UniqueEntityId.desde(productoId)))?.cantidad ?? null;

  beforeEach(() => {
    stocks = new InMemoryStockRepository();
    adapter = new InventarioInsumoAdapter(
      new RegistrarSalidasStockUseCase(stocks, new InMemoryEventPublisher()),
    );
  });

  it('descuenta todos los insumos del plato en un solo lote', async () => {
    await abrirFicha('pan', 10);
    await abrirFicha('carne', 5);
    await adapter.descontar([
      { insumoId: 'pan', cantidad: 1, referencia: 'receta:l1:pan' },
      { insumoId: 'carne', cantidad: 0.25, referencia: 'receta:l1:carne' },
    ]);
    expect(await saldoDe('pan')).toBe(9);
    expect(await saldoDe('carne')).toBe(4.75);
  });

  it('la cantidad que redondea a 0,000 se saltea con aviso y EL RESTO se descuenta igual', async () => {
    // La pizca de azafrán que explota a cero era la que reventaba el renglón
    // con los insumos anteriores ya commiteados — en cada plato, todos los
    // días. Ahora se saltea igual que el insumo sin ficha (es a propósito) y
    // la harina baja completa.
    await abrirFicha('harina', 10);
    await adapter.descontar([
      { insumoId: 'harina', cantidad: 0.5, referencia: 'receta:l2:harina' },
      { insumoId: 'azafran', cantidad: 0, referencia: 'receta:l2:azafran' },
    ]);
    expect(await saldoDe('harina')).toBe(9.5);
  });

  it('el insumo sin ficha se saltea con aviso y el resto del plato sale entero', async () => {
    await abrirFicha('pan', 10);
    await adapter.descontar([
      { insumoId: 'pan', cantidad: 1, referencia: 'receta:l3:pan' },
      { insumoId: 'sin-cargar', cantidad: 2, referencia: 'receta:l3:sin-cargar' },
    ]);
    expect(await saldoDe('pan')).toBe(9);
  });

  it('deja el stock negativo sin frenar: el plato ya se cocinó', async () => {
    await abrirFicha('carne', 0.1);
    await adapter.descontar([{ insumoId: 'carne', cantidad: 0.5, referencia: 'receta:l4:carne' }]);
    expect(await saldoDe('carne')).toBe(-0.4);
  });

  it('un error de negocio se convierte en ErrorDefinitivoDeEvento: reintentar no lo arregla', async () => {
    // NaN pasa el filtro del cero (NaN <= 0 es false) y revienta contra el
    // dominio. Es determinístico: el buzón tiene que fracasar con aviso, no
    // reintentarlo tres horas.
    await abrirFicha('pan', 10);
    await abrirFicha('raro', 5);
    await expect(
      adapter.descontar([
        { insumoId: 'pan', cantidad: 1, referencia: 'receta:l5:pan' },
        { insumoId: 'raro', cantidad: Number.NaN, referencia: 'receta:l5:raro' },
      ]),
    ).rejects.toThrow(ErrorDefinitivoDeEvento);
    // Y el todo-o-nada del lote dejó el pan como estaba.
    expect(await saldoDe('pan')).toBe(10);
  });

  it('un error transitorio sube tal cual, para que el buzón lo reintente', async () => {
    const caida = {
      execute: async () => {
        throw new Error('la base se cayó un segundo');
      },
    } as unknown as RegistrarSalidasStockUseCase;
    const adapterCaido = new InventarioInsumoAdapter(caida);
    await expect(
      adapterCaido.descontar([{ insumoId: 'pan', cantidad: 1, referencia: 'receta:l6:pan' }]),
    ).rejects.toThrow('la base se cayó un segundo');
    await expect(
      adapterCaido.descontar([{ insumoId: 'pan', cantidad: 1, referencia: 'receta:l6:pan' }]),
    ).rejects.not.toBeInstanceOf(ErrorDefinitivoDeEvento);
  });
});
