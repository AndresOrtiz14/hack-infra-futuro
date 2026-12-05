import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { StockProducto } from '../domain/entities/stock-producto.entity';
import { InMemoryStockRepository } from '../infrastructure/persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../infrastructure/persistence/in-memory/in-memory-movimiento-stock.repository';
import { PasarExistenciasAlJuntarUseCase } from './pasar-existencias-al-juntar.use-case';
import { RegistrarEntradaStockUseCase } from './registrar-entrada-stock.use-case';
import { PresentacionProductoPort } from './ports/presentacion-producto.port';

const LATA = 'lata';
const SIX = 'six-pack';
const LOCAL = 'local-1';

describe('Juntar dos fichas: el stock pasa convertido', () => {
  let stocks: InMemoryStockRepository;
  let pasar: PasarExistenciasAlJuntarUseCase;

  const cantidad = async (id: string) => (await stocks.buscarPorProducto(UniqueEntityId.desde(id)))?.cantidad;

  beforeEach(() => {
    stocks = new InMemoryStockRepository(new InMemoryMovimientoStockRepository());
    pasar = new PasarExistenciasAlJuntarUseCase(stocks, new InMemoryEventPublisher());
  });

  const conStock = (lata: number, six: number) =>
    SucursalContext.runEn(LOCAL, async () => {
      await stocks.guardar(StockProducto.crear({ productoId: UniqueEntityId.desde(LATA), cantidadInicial: lata }));
      await stocks.guardar(StockProducto.crear({ productoId: UniqueEntityId.desde(SIX), cantidadInicial: six }));
    });

  it('4 six-packs son 24 latas: la ficha vieja queda en 0 y la lata suma', async () => {
    await conStock(10, 4);
    await SucursalContext.runEn(LOCAL, async () => {
      expect(await pasar.execute({ deProductoId: SIX, aProductoId: LATA, equivalencia: 6 }, LOCAL)).toBe('pasado');
      expect(await cantidad(SIX)).toBe(0);
      expect(await cantidad(LATA)).toBe(34);
    });
  });

  it('la reentrega del evento no pasa dos veces', async () => {
    await conStock(10, 4);
    await SucursalContext.runEn(LOCAL, async () => {
      await pasar.execute({ deProductoId: SIX, aProductoId: LATA, equivalencia: 6 }, LOCAL);
      expect(await pasar.execute({ deProductoId: SIX, aProductoId: LATA, equivalencia: 6 }, LOCAL)).toBe('nada-que-pasar');
      expect(await cantidad(LATA)).toBe(34);
    });
  });
});

describe('Recibir en una presentación', () => {
  it('diez cajas de la presentación elegida entran convertidas con ESA presentación', async () => {
    const movimientos = new InMemoryMovimientoStockRepository();
    const stocks = new InMemoryStockRepository(movimientos);
    await stocks.guardar(StockProducto.crear({ productoId: UniqueEntityId.desde(LATA), cantidadInicial: 0 }));
    const pedidas: Array<string | null | undefined> = [];
    const presentaciones: PresentacionProductoPort = {
      unidadesDeBultos: (_id, bultos, presentacionId) => {
        pedidas.push(presentacionId);
        return Promise.resolve(bultos * (presentacionId === 'caja-24' ? 24 : 12));
      },
    };
    const entrada = new RegistrarEntradaStockUseCase(stocks, movimientos, new InMemoryEventPublisher(), presentaciones);
    // Decir la presentación ya es decir que no viene en unidades sueltas.
    await entrada.execute({ productoId: LATA, cantidad: 10, motivo: 'compra', presentacionId: 'caja-24' });
    expect(pedidas).toEqual(['caja-24']);
    expect((await stocks.buscarPorProducto(UniqueEntityId.desde(LATA)))?.cantidad).toBe(240);
  });
});
