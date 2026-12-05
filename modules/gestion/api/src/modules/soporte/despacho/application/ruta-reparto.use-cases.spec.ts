import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Pedido } from '../domain/entities/pedido.entity';
import { RutaReparto } from '../domain/entities/ruta-reparto.entity';
import { PedidoRepository } from '../domain/repositories/pedido.repository';
import { RutaRepartoRepository } from '../domain/repositories/ruta-reparto.repository';
import { DevolucionQueNoCalzaConElPedidoException, PedidoNoEncontradoException } from '../despacho.exceptions';
import { itemRemitoDesde } from './item-remito.input';
import { ArmarRutaUseCase, MarcarParadaUseCase } from './ruta-reparto.use-cases';

/** Las rutas del negocio en memoria. El candado no hace falta: los tests corren de a uno. */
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
    if (ruta === undefined) return null;
    const resultado = await trabajo(ruta);
    this.guardadas.set(id.toString(), ruta);
    return resultado;
  }
  listarDelDia(): Promise<RutaReparto[]> {
    return Promise.resolve([...this.guardadas.values()]);
  }
}

/** Los pedidos de ESTE negocio: el de otro no está, igual que en la base. */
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

const MARRAQUETA = '0b6c1c3e-4444-4000-8000-000000000001';
const HALLULLA = '0b6c1c3e-4444-4000-8000-000000000002';
const DE_OTRO_NEGOCIO = '0b6c1c3e-4444-4000-8000-0000000000ff';

describe('Rutas de reparto', () => {
  let rutas: RutasEnMemoria;
  let pedidos: PedidosEnMemoria;

  /** El almacén de la esquina: 200 marraquetas en dos renglones, y 50 hallullas. */
  async function pedidoDelAlmacen(): Promise<string> {
    const pedido = Pedido.crear({ clienteId: UniqueEntityId.crear(), fechaEntrega: new Date('2026-11-30T12:00:00') });
    pedido.agregarItem(itemRemitoDesde({ productoId: MARRAQUETA, descripcion: 'Marraqueta', cantidad: 150, precioUnitario: 150 }));
    pedido.agregarItem(itemRemitoDesde({ productoId: MARRAQUETA, descripcion: 'Marraqueta', cantidad: 50, precioUnitario: 150 }));
    pedido.agregarItem(itemRemitoDesde({ productoId: HALLULLA, descripcion: 'Hallulla', cantidad: 50, precioUnitario: 160 }));
    await pedidos.guardar(pedido);
    return pedido.id.toString();
  }

  beforeEach(() => {
    rutas = new RutasEnMemoria();
    pedidos = new PedidosEnMemoria();
  });

  describe('armar la ruta', () => {
    it('con un pedido de otro negocio no se arma, y no queda ninguna ruta', async () => {
      const propio = await pedidoDelAlmacen();

      await expect(
        new ArmarRutaUseCase(rutas, pedidos).execute({
          nombre: 'Zona sur',
          fecha: '2026-11-30',
          pedidoIds: [propio, DE_OTRO_NEGOCIO],
        }),
      ).rejects.toBeInstanceOf(PedidoNoEncontradoException);
      expect(rutas.guardadas.size).toBe(0);
    });

    it('con los pedidos del negocio se arma en el orden en que llegan', async () => {
      const primero = await pedidoDelAlmacen();
      const segundo = await pedidoDelAlmacen();

      const { id } = await new ArmarRutaUseCase(rutas, pedidos).execute({
        nombre: 'Zona sur',
        fecha: '2026-11-30',
        pedidoIds: [segundo, primero],
      });

      expect(rutas.guardadas.get(id)?.paradas.map((p) => p.pedidoId.toString())).toEqual([segundo, primero]);
    });
  });

  describe('lo devuelto en la puerta', () => {
    async function rutaCon(pedidoId: string): Promise<string> {
      return (await new ArmarRutaUseCase(rutas, pedidos).execute({ nombre: 'Zona sur', fecha: '2026-11-30', pedidoIds: [pedidoId] })).id;
    }

    const paradaDe = (rutaId: string) => rutas.guardadas.get(rutaId)!.paradas[0];

    it('no puede volver más de lo que salió: 210 marraquetas de las 200 se rechaza y la parada queda como estaba', async () => {
      const pedidoId = await pedidoDelAlmacen();
      const rutaId = await rutaCon(pedidoId);

      await expect(
        new MarcarParadaUseCase(rutas, pedidos).execute({
          rutaId,
          pedidoId,
          estado: 'entregada',
          devoluciones: [{ productoId: MARRAQUETA, cantidad: 210 }],
        }),
      ).rejects.toBeInstanceOf(DevolucionQueNoCalzaConElPedidoException);
      expect(paradaDe(rutaId).estado).toBe('por_entregar');
      expect(paradaDe(rutaId).devoluciones).toEqual([]);
    });

    it('no puede volver un producto que no venía en el pedido', async () => {
      const pedidoId = await pedidoDelAlmacen();
      const rutaId = await rutaCon(pedidoId);

      await expect(
        new MarcarParadaUseCase(rutas, pedidos).execute({
          rutaId,
          pedidoId,
          estado: 'entregada',
          devoluciones: [{ productoId: '0b6c1c3e-4444-4000-8000-000000000099', cantidad: 1 }],
        }),
      ).rejects.toBeInstanceOf(DevolucionQueNoCalzaConElPedidoException);
    });

    it('hasta lo que salió sí: se suman los renglones del mismo producto', async () => {
      const pedidoId = await pedidoDelAlmacen();
      const rutaId = await rutaCon(pedidoId);

      await new MarcarParadaUseCase(rutas, pedidos).execute({
        rutaId,
        pedidoId,
        estado: 'entregada',
        devoluciones: [
          { productoId: MARRAQUETA, cantidad: 200 },
          { productoId: HALLULLA, cantidad: 10 },
        ],
      });

      expect(paradaDe(rutaId).estado).toBe('entregada');
      expect(paradaDe(rutaId).devoluciones).toEqual([
        { productoId: MARRAQUETA, cantidad: 200 },
        { productoId: HALLULLA, cantidad: 10 },
      ]);
    });

    it('en una parada que no se entregó lo devuelto no se mira: volvió el pedido entero', async () => {
      const pedidoId = await pedidoDelAlmacen();
      const rutaId = await rutaCon(pedidoId);

      await new MarcarParadaUseCase(rutas, pedidos).execute({
        rutaId,
        pedidoId,
        estado: 'no_estaba',
        devoluciones: [{ productoId: MARRAQUETA, cantidad: 999 }],
      });

      expect(paradaDe(rutaId).estado).toBe('no_estaba');
    });
  });
});
