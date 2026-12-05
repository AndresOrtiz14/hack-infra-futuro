import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Pedido } from './pedido.entity';
import { ItemRemito } from './item-remito.entity';

/**
 * Revisión del front del 15-09: un pedido que retira el cliente se quedaba
 * "en camino" para siempre, con Anular como única salida, porque entregar
 * exigía un documento que en el mostrador no existe todavía.
 */
describe('Pedido · la entrega', () => {
  function pedidoConAlgo(): Pedido {
    const pedido = Pedido.crear({ clienteId: UniqueEntityId.crear(), fechaEntrega: new Date('2026-09-30') });
    pedido.agregarItem(
      ItemRemito.crear({ descripcion: 'Saco de harina', cantidad: 2, precioUnitario: Money.desdePesos(25000) }),
    );
    return pedido;
  }

  it('se entrega sin documento: lo retiró el cliente y la boleta sale de Vender', () => {
    const pedido = pedidoConAlgo();

    pedido.entregar(null);

    expect(pedido.estado).toBe('entregado');
    expect(pedido.documentoId).toBeNull();
  });

  it('el que salió en el camión también se puede cerrar sin papel propio', () => {
    const pedido = pedidoConAlgo();
    pedido.despachar(UniqueEntityId.crear());

    pedido.entregar(null);

    expect(pedido.estado).toBe('entregado');
  });

  it('con documento sigue quedando atado a la venta que la respalda', () => {
    const pedido = pedidoConAlgo();
    const venta = UniqueEntityId.crear();

    pedido.entregar(venta);

    expect(pedido.documentoId?.toString()).toBe(venta.toString());
  });

  it('un pedido sin nada adentro no se entrega', () => {
    const pedido = Pedido.crear({ clienteId: UniqueEntityId.crear(), fechaEntrega: new Date('2026-09-30') });

    expect(() => pedido.entregar(null)).toThrow();
  });
});
