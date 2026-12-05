import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { StockProducto } from '../../domain/entities/stock-producto.entity';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { InMemoryStockRepository } from '../persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../persistence/in-memory/in-memory-movimiento-stock.repository';
import { OnRemitoEmitidoHandler } from './on-remito-emitido.handler';
import { OnRemitoAnuladoHandler } from './on-remito-anulado.handler';

const CAJAS = 'cajas-1';
const BOLSAS = 'bolsas-1';
const SIN_FICHA = 'sin-ficha-1';

/**
 * Auditoría del 19-10: la guía con stock insuficiente se saltaba la línea
 * entera (el camión se llevaba 10 cajas y el sistema seguía diciendo 8), y al
 * anularla se reponía la cantidad completa del papel aunque nunca hubiera bajado.
 */
describe('Guías de despacho y stock', () => {
  let bus: DomainEventBus;
  let stocks: InMemoryStockRepository;
  let movimientos: InMemoryMovimientoStockRepository;

  const cantidadDe = async (productoId: string) =>
    (await stocks.buscarPorProducto(UniqueEntityId.desde(productoId)))!.cantidad;
  const evento = (nombre: 'remito.emitido' | 'remito.anulado', items: unknown[], id = 'remito-1') =>
    bus.publishStrict({ eventName: nombre, aggregateId: id, occurredOn: new Date(), numero: 1, clienteId: 'c', items } as never);

  beforeEach(async () => {
    bus = new DomainEventBus();
    movimientos = new InMemoryMovimientoStockRepository();
    stocks = new InMemoryStockRepository(movimientos);
    await stocks.guardar(StockProducto.crear({ productoId: UniqueEntityId.desde(CAJAS), cantidadInicial: 8 }));
    await stocks.guardar(StockProducto.crear({ productoId: UniqueEntityId.desde(BOLSAS), cantidadInicial: 20 }));
    const publisher = new InMemoryEventPublisher();
    new OnRemitoEmitidoHandler(bus, new RegistrarSalidaStockUseCase(stocks, movimientos, publisher)).onModuleInit();
    new OnRemitoAnuladoHandler(bus, new RegistrarEntradaStockUseCase(stocks, movimientos, publisher), movimientos).onModuleInit();
  });

  it('la guía descuenta cada línea con producto, y el renglón libre no mueve nada', async () => {
    await evento('remito.emitido', [
      { productoId: CAJAS, cantidad: 3 },
      { productoId: null, cantidad: 1 },
      { productoId: BOLSAS, cantidad: 2 },
    ]);
    expect(await cantidadDe(CAJAS)).toBe(5);
    expect(await cantidadDe(BOLSAS)).toBe(18);
  });

  it('sin stock suficiente descuenta igual y deja el negativo, en vez de saltarse la línea', async () => {
    await evento('remito.emitido', [{ productoId: CAJAS, cantidad: 10 }]);
    expect(await cantidadDe(CAJAS)).toBe(-2);
  });

  it('el producto sin ficha no frena las demás líneas', async () => {
    await evento('remito.emitido', [
      { productoId: SIN_FICHA, cantidad: 1 },
      { productoId: BOLSAS, cantidad: 5 },
    ]);
    expect(await cantidadDe(BOLSAS)).toBe(15);
  });

  it('anular repone exactamente lo que bajó, y una sola vez', async () => {
    await evento('remito.emitido', [{ productoId: CAJAS, cantidad: 10 }, { productoId: BOLSAS, cantidad: 2 }]);
    await evento('remito.anulado', [{ productoId: CAJAS, cantidad: 10 }, { productoId: BOLSAS, cantidad: 2 }]);
    await evento('remito.anulado', [{ productoId: CAJAS, cantidad: 10 }, { productoId: BOLSAS, cantidad: 2 }]);
    expect(await cantidadDe(CAJAS)).toBe(8);
    expect(await cantidadDe(BOLSAS)).toBe(20);
  });

  it('anular una línea que nunca descontó no inventa mercadería', async () => {
    // Una guía vieja: la línea se había saltado y el kardex no tiene su salida.
    await evento('remito.anulado', [{ productoId: CAJAS, cantidad: 10 }], 'remito-viejo');
    expect(await cantidadDe(CAJAS)).toBe(8);
  });
});
