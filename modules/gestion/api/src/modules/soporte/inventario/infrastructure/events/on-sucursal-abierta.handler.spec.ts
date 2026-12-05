import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { AbrirStockProductoUseCase } from '../../application/abrir-stock-producto.use-case';
import { ComoSeReponePort } from '../../application/ports/como-se-repone.port';
import { InMemoryStockRepository } from '../persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../persistence/in-memory/in-memory-movimiento-stock.repository';
import { OnSucursalAbiertaHandler } from './on-sucursal-abierta.handler';

const CENTRO = '11111111-1111-4111-8111-111111111111';
const NORTE = '22222222-2222-4222-8222-222222222222';
const VIEJO = UniqueEntityId.crear().toString();
const NUEVO = UniqueEntityId.crear().toString();

class NadaSeArmaEnLaCocina extends ComoSeReponePort {
  loArmaLaCocina(): Promise<boolean> {
    return Promise.resolve(false);
  }
  minimoParaAvisar(): Promise<number> {
    return Promise.resolve(0);
  }
}

/**
 * REABRIR UN LOCAL (24-10-2026): el producto que se creó mientras estuvo
 * cerrado abrió su ficha solo en los locales abiertos. Al reabrirlo, inventario
 * le abre la que falta, y lo que ya tenía ficha (con su stock) no se toca.
 */
describe('OnSucursalAbiertaHandler · al reabrir un local', () => {
  it('abre en 0 la ficha de lo que se creó mientras estuvo cerrado, sin tocar lo que ya tenía', async () => {
    const movimientos = new InMemoryMovimientoStockRepository();
    const stocks = new InMemoryStockRepository(movimientos);
    const abrir = new AbrirStockProductoUseCase(stocks, movimientos, new InMemoryEventPublisher(), new NadaSeArmaEnLaCocina());
    // Antes de cerrarse, Norte tenía 7 del producto viejo.
    await SucursalContext.runEn(CENTRO, () => abrir.execute({ productoId: VIEJO, cantidadInicial: 3 }));
    await SucursalContext.runEn(NORTE, () => abrir.execute({ productoId: VIEJO, cantidadInicial: 7 }));
    // Con Norte cerrado, el producto nuevo abrió ficha solo en Centro.
    await SucursalContext.runEn(CENTRO, () => abrir.execute({ productoId: NUEVO }));

    const suscripciones = new Map<string, (e: unknown) => Promise<void>>();
    const bus = { subscribe: (nombre: string, fn: (e: unknown) => Promise<void>) => suscripciones.set(nombre, fn) };
    new OnSucursalAbiertaHandler(bus as unknown as DomainEventBus, abrir, stocks).onModuleInit();

    const alReabrir = suscripciones.get('sucursal.reabierta');
    expect(alReabrir).toBeDefined();
    await alReabrir!({ eventName: 'sucursal.reabierta', aggregateId: NORTE, occurredOn: new Date(), nombre: 'Norte' });

    const enNorte = await SucursalContext.runEn(NORTE, () => stocks.listar());
    const cantidad = (id: string) => enNorte.find((s) => s.productoId.toString() === id)?.cantidad;
    expect(cantidad(NUEVO)).toBe(0);
    expect(cantidad(VIEJO)).toBe(7);
  });
});
