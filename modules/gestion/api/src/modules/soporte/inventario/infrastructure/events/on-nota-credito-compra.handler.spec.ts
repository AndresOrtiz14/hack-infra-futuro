import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { StockProducto } from '../../domain/entities/stock-producto.entity';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { CostoDelProductoPort } from '../../application/ports/costo-del-producto.port';
import { PresentacionProductoPort } from '../../application/ports/presentacion-producto.port';
import { InMemoryStockRepository } from '../persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../persistence/in-memory/in-memory-movimiento-stock.repository';
import { OnCompraIngresadaHandler } from './on-compra-ingresada.handler';
import { OnNotaCreditoCompraHandler } from './on-nota-credito-compra.handler';

const MANI = 'mani-1';

type Correccion = Parameters<CostoDelProductoPort['corregirPorNotaDeCredito']>[0];

/** Anota lo que inventario le pide al catálogo, sin hacer la cuenta (esa vive en `Producto`). */
class CostosAnotados extends CostoDelProductoPort {
  readonly correcciones: Correccion[] = [];
  loActualizaLaCompra(): Promise<boolean> {
    return Promise.resolve(true);
  }
  ponderarPorCompra(): Promise<void> {
    return Promise.resolve();
  }
  corregirPorNotaDeCredito(input: Correccion): Promise<void> {
    this.correcciones.push(input);
    return Promise.resolve();
  }
}

class SinPresentaciones extends PresentacionProductoPort {
  unidadesDeBultos(_productoId: string, bultos: number): Promise<number> {
    return Promise.resolve(bultos);
  }
}

/**
 * La revisión del 28-11-2026: compraste 10 maní a $1.000, vendiste 9 y llega
 * una nota de crédito de precio por $2.000. El catálogo no sabía cuántas
 * unidades traía la factura, así que toda la rebaja caía en la que quedaba y
 * el costo quedaba en $0. Inventario se lo dice, sacado del kardex.
 */
describe('OnNotaCreditoCompraHandler · la rebaja de precio sabe cuántas traía la factura', () => {
  let bus: DomainEventBus;
  let costos: CostosAnotados;

  const nota = (extra: { facturaReferenciaId?: string | null; devuelveMercaderia?: boolean }) =>
    bus.publishStrict({
      eventName: 'compra.nota-credito',
      aggregateId: 'nota-1',
      occurredOn: new Date(),
      devuelveMercaderia: false,
      lineas: [{ productoId: MANI, cantidad: 1, enBultos: false, netoLinea: 2000 }],
      ...extra,
    } as never);

  beforeEach(async () => {
    bus = new DomainEventBus();
    const movimientos = new InMemoryMovimientoStockRepository();
    const stocks = new InMemoryStockRepository(movimientos);
    await stocks.guardar(StockProducto.crear({ productoId: UniqueEntityId.desde(MANI), cantidadInicial: 0 }));
    const publisher = new InMemoryEventPublisher();
    const entrada = new RegistrarEntradaStockUseCase(stocks, movimientos, publisher);
    const salida = new RegistrarSalidaStockUseCase(stocks, movimientos, publisher);
    costos = new CostosAnotados();
    new OnCompraIngresadaHandler(bus, entrada, salida).onModuleInit();
    new OnNotaCreditoCompraHandler(bus, salida, stocks, movimientos, new SinPresentaciones(), costos).onModuleInit();

    // La factura: 10 en un renglón, más 2 del mismo maní en otro con 1 descartado.
    await bus.publishStrict({
      eventName: 'compra.ingresada',
      aggregateId: 'factura-1',
      occurredOn: new Date(),
      lineas: [
        { productoId: MANI, cantidad: 10 },
        { productoId: MANI, cantidad: 2, descartado: 1 },
      ],
    } as never);
    await salida.execute({ productoId: MANI, cantidad: 10, motivo: 'venta', referenciaId: 'venta:1:0' });
  });

  it('sin devolución, le pasa al catálogo las unidades que entraron con la factura, descarte incluido', async () => {
    await nota({ facturaReferenciaId: 'factura-1' });

    expect(costos.correcciones).toEqual([
      expect.objectContaining({ productoId: MANI, saldoAntes: 1, unidadesQueSalen: 0, unidadesDeLaFactura: 12 }),
    ]);
  });

  it('la nota sin su factura no tiene entre qué repartir la rebaja', async () => {
    await nota({ facturaReferenciaId: null });

    expect(costos.correcciones).toEqual([expect.objectContaining({ unidadesDeLaFactura: null })]);
  });

  it('con devolución, la cuenta es con lo que sale y no hace falta la factura', async () => {
    await nota({ facturaReferenciaId: 'factura-1', devuelveMercaderia: true });

    expect(costos.correcciones).toEqual([
      expect.objectContaining({ saldoAntes: 1, unidadesQueSalen: 1, unidadesDeLaFactura: null }),
    ]);
  });
});
