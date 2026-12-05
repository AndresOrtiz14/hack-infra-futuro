import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Pedido } from '../../domain/entities/pedido.entity';
import { ItemRemito } from '../../domain/entities/item-remito.entity';
import { RemitoNoAnulableException } from '../../despacho.exceptions';
import { RemitoGuiaAdapter } from './remito-guia.adapter';

/**
 * LA GUÍA QUE YA SE ANULÓ O SE FACTURÓ NO TRABA EL CIERRE (S44, auditoría del
 * 12-11). Al cerrar la ruta, lo que no se entregó anula su guía: si un cierre
 * anterior ya la anuló, o en la oficina la facturaron, anularla de nuevo
 * fallaba y la ruta no se podía rendir nunca.
 */
describe('RemitoGuiaAdapter · devolver lo que no se entregó', () => {
  function armar() {
    const remitoId = UniqueEntityId.crear();
    const pedido = Pedido.crear({ clienteId: UniqueEntityId.crear(), fechaEntrega: new Date(2026, 10, 28) });
    pedido.agregarItem(ItemRemito.crear({ productoId: null, descripcion: 'Pan', cantidad: 10, precioUnitario: Money.desdePesos(100) }));
    pedido.entregar(remitoId);
    const pedidos = { buscarPorId: jest.fn(() => Promise.resolve(pedido)), guardar: jest.fn(() => Promise.resolve()) };
    const anular = { execute: jest.fn(() => Promise.resolve()) };
    const adapter = new RemitoGuiaAdapter({} as never, {} as never, anular as never, {} as never, {} as never, pedidos as never);
    return { adapter, anular, pedido, remitoId };
  }

  it('anula la guía del pedido que volvió', async () => {
    const { adapter, anular, pedido, remitoId } = armar();
    await adapter.devolver(pedido.id.toString());
    expect(anular.execute).toHaveBeenCalledWith({ remitoId: remitoId.toString() });
  });

  it('si la guía ya estaba anulada o facturada, no falla', async () => {
    const { adapter, anular, pedido, remitoId } = armar();
    anular.execute.mockRejectedValueOnce(new RemitoNoAnulableException(remitoId.toString(), 'facturado'));
    await expect(adapter.devolver(pedido.id.toString())).resolves.toBeUndefined();
  });

  it('cualquier otro error sí se dice: el cierre se reintenta', async () => {
    const { adapter, anular, pedido } = armar();
    anular.execute.mockRejectedValueOnce(new Error('se cortó'));
    await expect(adapter.devolver(pedido.id.toString())).rejects.toThrow('se cortó');
  });
});
