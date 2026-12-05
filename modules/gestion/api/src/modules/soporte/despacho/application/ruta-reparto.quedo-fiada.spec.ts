import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Pedido } from '../domain/entities/pedido.entity';
import { RutaReparto } from '../domain/entities/ruta-reparto.entity';
import { PedidoRepository } from '../domain/repositories/pedido.repository';
import { RutaRepartoRepository } from '../domain/repositories/ruta-reparto.repository';
import { CircuitoDeDespachoPort } from './ports/circuito-de-despacho.port';
import { DocumentoDePedidoPort } from './ports/documento-de-pedido.port';
import { itemRemitoDesde } from './item-remito.input';
import { MarcarParadaUseCase, claveDeLaBoletaDelPedido, claveDeLaBoletaFiadaDelPedido } from './ruta-reparto.use-cases';

class RutasEnMemoria extends RutaRepartoRepository {
  readonly guardadas = new Map<string, RutaReparto>();
  guardar(ruta: RutaReparto): Promise<void> {
    this.guardadas.set(ruta.id.toString(), ruta);
    return Promise.resolve();
  }
  buscarPorId(id: UniqueEntityId): Promise<RutaReparto | null> {
    return Promise.resolve(this.guardadas.get(id.toString()) ?? null);
  }
  async conCandado<R>(id: UniqueEntityId, trabajo: (ruta: RutaReparto) => Promise<R>): Promise<R | null> {
    const ruta = this.guardadas.get(id.toString());
    return ruta === undefined ? null : trabajo(ruta);
  }
  listarDelDia(): Promise<RutaReparto[]> {
    return Promise.resolve([...this.guardadas.values()]);
  }
}

class PedidosEnMemoria extends PedidoRepository {
  readonly guardados = new Map<string, Pedido>();
  guardar(pedido: Pedido): Promise<void> {
    this.guardados.set(pedido.id.toString(), pedido);
    return Promise.resolve();
  }
  buscarPorId(id: UniqueEntityId): Promise<Pedido | null> {
    return Promise.resolve(this.guardados.get(id.toString()) ?? null);
  }
  listarPendientes(): Promise<Pedido[]> {
    return Promise.resolve([...this.guardados.values()]);
  }
}

describe('MarcarParada: "Quedó fiada" sale a crédito, a la cuenta del cliente', () => {
  let rutas: RutasEnMemoria;
  let pedidos: PedidosEnMemoria;
  let emitirVenta: jest.Mock;
  let marcar: MarcarParadaUseCase;
  let rutaId: string;
  let pedidoId: string;
  let clienteId: string;

  beforeEach(async () => {
    rutas = new RutasEnMemoria();
    pedidos = new PedidosEnMemoria();
    emitirVenta = jest.fn().mockResolvedValue({ ventaId: UniqueEntityId.crear().toString(), total: 24000 });
    const documentos = { emitirVenta, registrarCobro: jest.fn() } as unknown as DocumentoDePedidoPort;
    const circuito = { actual: jest.fn().mockResolvedValue('al_entregar') } as unknown as CircuitoDeDespachoPort;
    marcar = new MarcarParadaUseCase(rutas, pedidos, documentos, circuito);

    const cliente = UniqueEntityId.crear();
    clienteId = cliente.toString();
    const pedido = Pedido.crear({ clienteId: cliente, fechaEntrega: new Date('2026-11-30T12:00:00') });
    pedido.agregarItem(itemRemitoDesde({ descripcion: 'Cerveza caja', cantidad: 2, precioUnitario: 12000 }));
    await pedidos.guardar(pedido);
    pedidoId = pedido.id.toString();
    const ruta = RutaReparto.crear({ nombre: 'Zona sur', fecha: new Date('2026-11-30T12:00:00'), pedidoIds: [pedidoId] });
    await rutas.guardar(ruta);
    rutaId = ruta.id.toString();
  });

  it('entregada sin cobro emite la venta como fiado, con su propia clave', async () => {
    await marcar.execute({ rutaId, pedidoId, estado: 'entregada' });

    expect(emitirVenta).toHaveBeenCalledWith(
      expect.objectContaining({ clienteId, fiado: true, clave: claveDeLaBoletaFiadaDelPedido(pedidoId) }),
    );
  });

  it('entregada y cobrada sigue saliendo al contado, con la clave de siempre', async () => {
    await marcar.execute({ rutaId, pedidoId, estado: 'entregada', cobro: { monto: 24000, medioPago: 'efectivo' } });

    expect(emitirVenta).toHaveBeenCalledWith(
      expect.objectContaining({ fiado: false, clave: claveDeLaBoletaDelPedido(pedidoId) }),
    );
  });

  it('si el tope del cliente frena el fiado, el error sube y todavía se puede cobrar en la puerta', async () => {
    // Que la parada no quede entregada lo garantiza el candado de la ruta (la
    // transacción se deshace); acá se mira que el cobro vaya con otra clave.
    emitirVenta.mockRejectedValueOnce(new Error('Ya debe $90.000 y su tope es $100.000'));

    await expect(marcar.execute({ rutaId, pedidoId, estado: 'entregada' })).rejects.toThrow(/tope/);

    await marcar.execute({ rutaId, pedidoId, estado: 'entregada', cobro: { monto: 24000, medioPago: 'efectivo' } });
    expect(emitirVenta).toHaveBeenLastCalledWith(
      expect.objectContaining({ fiado: false, clave: claveDeLaBoletaDelPedido(pedidoId) }),
    );
  });
});
