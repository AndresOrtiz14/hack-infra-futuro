import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryStockRepository } from '../infrastructure/persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../infrastructure/persistence/in-memory/in-memory-movimiento-stock.repository';
import { AbrirStockProductoUseCase } from './abrir-stock-producto.use-case';
import { RegistrarSalidaStockUseCase } from './registrar-salida-stock.use-case';
import { ProductosDelTraspasoPort, ProductoParaTraspaso } from './ports/productos-del-traspaso.port';
import { DiferenciaGrandeEnElStock } from '../domain/events/diferencia-grande.event';

const VINO = '44444444-4444-4444-8444-444444444444';

class UnVino extends ProductosDelTraspasoPort {
  datos(ids: string[]): Promise<Map<string, ProductoParaTraspaso>> {
    return Promise.resolve(new Map(ids.map((id) => [id, { nombre: 'Vino reserva', unidad: 'un', costo: 3000 }])));
  }
}

/**
 * LA SALIDA A MANO GRANDE AVISA AL DUEÑO (revisión del 28-11-2026, #113), con
 * el mismo umbral que el conteo: más de $20.000 a costo, o más del 10 % de lo
 * que había si pasa de $5.000.
 */
describe('RegistrarSalidaStock · la salida a mano grande avisa', () => {
  let stocks: InMemoryStockRepository;
  let movimientos: InMemoryMovimientoStockRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(async () => {
    movimientos = new InMemoryMovimientoStockRepository();
    stocks = new InMemoryStockRepository(movimientos);
    publisher = new InMemoryEventPublisher();
    await new AbrirStockProductoUseCase(stocks, movimientos, publisher, {
      loArmaLaCocina: () => Promise.resolve(false),
      minimoParaAvisar: () => Promise.resolve(0),
    }).execute({ productoId: VINO, cantidadInicial: 100 });
    publisher.limpiar();
  });

  const salida = () => new RegistrarSalidaStockUseCase(stocks, movimientos, publisher, new UnVino());
  const avisos = () => publisher.publicados.filter((e): e is DiferenciaGrandeEnElStock => e instanceof DiferenciaGrandeEnElStock);

  it('una merma de $24.000 a costo avisa, con el producto y la plata', async () => {
    await salida().execute({
      productoId: VINO,
      cantidad: 8,
      motivo: 'merma',
      referenciaId: 'salida-manual:clave-1',
      avisarSiEsGrande: { sucursalId: 'local-1' },
    });

    expect(avisos()).toHaveLength(1);
    expect(avisos()[0]).toMatchObject({
      origen: 'merma',
      plata: -24000,
      sucursalId: 'local-1',
      aggregateId: `merma:${VINO}:salida-manual:clave-1`,
    });
    expect(avisos()[0].productos[0]).toMatchObject({ descripcion: 'Vino reserva', diferencia: -8 });
  });

  it('una merma chica no avisa', async () => {
    await salida().execute({ productoId: VINO, cantidad: 1, motivo: 'merma', avisarSiEsGrande: { sucursalId: null } });

    expect(avisos()).toEqual([]);
  });

  it('cambiarle el nombre a la salida no la esconde: la corrección grande también avisa', async () => {
    await salida().execute({ productoId: VINO, cantidad: 10, motivo: 'ajuste_manual', avisarSiEsGrande: { sucursalId: null } });

    expect(avisos()).toHaveLength(1);
  });

  it('la salida de una venta o de un remito no avisa: no lo pide', async () => {
    await salida().execute({ productoId: VINO, cantidad: 50, motivo: 'venta' });

    expect(avisos()).toEqual([]);
  });

  it('el reintento de la misma salida no avisa dos veces', async () => {
    const una = {
      productoId: VINO,
      cantidad: 8,
      motivo: 'merma',
      referenciaId: 'salida-manual:clave-2',
      avisarSiEsGrande: { sucursalId: null },
    };
    await salida().execute(una);
    await salida().execute(una);

    expect(avisos()).toHaveLength(1);
  });
});
