import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Pedido } from '../../domain/entities/pedido.entity';
import { ItemRemito } from '../../domain/entities/item-remito.entity';
import { RemitoGuiaAdapter } from './remito-guia.adapter';

/**
 * CON GUÍA, EL CAMIÓN NO LE SACA GUÍA A UN PEDIDO ANULADO (revisión del 28-11).
 * "Salió el camión" emitía la guía del pedido anulado y se cortaba ahí: los
 * pedidos que venían después quedaban sin guía.
 */
describe('RemitoGuiaAdapter · despachar', () => {
  function armar(anulado: boolean) {
    const pedido = Pedido.crear({ clienteId: UniqueEntityId.crear(), fechaEntrega: new Date(2026, 10, 28) });
    pedido.agregarItem(ItemRemito.crear({ productoId: null, descripcion: 'Pan', cantidad: 10, precioUnitario: Money.desdePesos(100) }));
    if (anulado) pedido.anular();
    const crearBorrador = { execute: jest.fn(() => Promise.resolve({ id: UniqueEntityId.crear().toString() })) };
    const emitir = { execute: jest.fn(() => Promise.resolve()) };
    const pedidos = { buscarPorId: jest.fn(() => Promise.resolve(pedido)), guardar: jest.fn(() => Promise.resolve()) };
    const adapter = new RemitoGuiaAdapter(crearBorrador as never, emitir as never, {} as never, {} as never, {} as never, pedidos as never);
    return { adapter, crearBorrador, emitir, pedido };
  }

  it('el pedido anulado no sale con guía', async () => {
    const { adapter, crearBorrador, emitir, pedido } = armar(true);
    await adapter.despachar(pedido.id.toString());
    expect(crearBorrador.execute).not.toHaveBeenCalled();
    expect(emitir.execute).not.toHaveBeenCalled();
  });

  it('el que no está anulado sale con su guía, como siempre', async () => {
    const { adapter, emitir, pedido } = armar(false);
    await adapter.despachar(pedido.id.toString());
    expect(emitir.execute).toHaveBeenCalledTimes(1);
    expect(pedido.estado).toBe('entregado');
  });
});
