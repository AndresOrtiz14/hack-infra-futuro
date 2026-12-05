import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { RutaReparto, type Parada, type RutaRepartoProps } from '../domain/entities/ruta-reparto.entity';
import { RutaRepartoRepository } from '../domain/repositories/ruta-reparto.repository';
import { Pedido, type PedidoProps } from '../domain/entities/pedido.entity';
import { ItemRemito } from '../domain/entities/item-remito.entity';
import { PedidoRepository } from '../domain/repositories/pedido.repository';
import { PedidoAnuladoException, PedidoYaEntregadoEnLaRutaException } from '../despacho.exceptions';
import { CircuitoDeDespachoPort } from './ports/circuito-de-despacho.port';
import { AnularPedidoUseCase } from './pedido.use-cases';
import { MarcarParadaUseCase } from './ruta-reparto.use-cases';

/**
 * LAS RUTAS EN MEMORIA, CON LA TRANSACCIÓN DE VERDAD: guarda una foto y no el
 * objeto, así que lo que se cambia adentro de `conCandado` solo queda si el
 * trabajo termina bien, como con el rollback de la base.
 */
class RutasEnMemoria extends RutaRepartoRepository {
  private readonly fotos = new Map<string, RutaRepartoProps>();

  guardar(ruta: RutaReparto): Promise<void> {
    this.fotos.set(ruta.id.toString(), copia({
      nombre: ruta.nombre,
      fecha: ruta.fecha,
      estado: ruta.estado,
      repartidorId: ruta.repartidorId,
      paradas: ruta.paradas as Parada[],
    }));
    return Promise.resolve();
  }

  buscarPorId(id: UniqueEntityId): Promise<RutaReparto | null> {
    const props = this.fotos.get(id.toString());
    return Promise.resolve(props === undefined ? null : RutaReparto.desdePersistencia(copia(props), id));
  }

  async conCandado<R>(id: UniqueEntityId, trabajo: (ruta: RutaReparto) => Promise<R>): Promise<R | null> {
    const ruta = await this.buscarPorId(id);
    if (ruta === null) return null;
    const resultado = await trabajo(ruta);
    await this.guardar(ruta);
    return resultado;
  }

  override rutasAbiertasCon(pedidoId: UniqueEntityId): Promise<UniqueEntityId[]> {
    return Promise.resolve(
      [...this.fotos.entries()]
        .filter(([, r]) => r.estado !== 'cerrada' && r.paradas.some((p) => p.pedidoId.equals(pedidoId)))
        .map(([id]) => UniqueEntityId.desde(id)),
    );
  }

  listarDelDia(): Promise<RutaReparto[]> {
    return Promise.all([...this.fotos.keys()].map(async (id) => (await this.buscarPorId(UniqueEntityId.desde(id))) as RutaReparto));
  }
}

function copia(props: RutaRepartoProps): RutaRepartoProps {
  return {
    ...props,
    fecha: new Date(props.fecha.getTime()),
    paradas: props.paradas.map((p) => ({ ...p, devoluciones: p.devoluciones.map((d) => ({ ...d })) })),
  };
}

/** Los pedidos, también como foto: lo que no se guardó no queda. */
class PedidosEnMemoria extends PedidoRepository {
  private readonly fotos = new Map<string, PedidoProps>();
  guardar(pedido: Pedido): Promise<void> {
    this.fotos.set(pedido.id.toString(), {
      clienteId: pedido.clienteId,
      fechaEntrega: pedido.fechaEntrega,
      estado: pedido.estado,
      items: [...pedido.items],
      notas: pedido.notas,
      documentoId: pedido.documentoId,
      direccionEntrega: pedido.direccionEntrega,
      telefonoContacto: pedido.telefonoContacto,
      repartidorId: pedido.repartidorId,
    });
    return Promise.resolve();
  }
  buscarPorId(id: UniqueEntityId): Promise<Pedido | null> {
    const props = this.fotos.get(id.toString());
    return Promise.resolve(props === undefined ? null : Pedido.desdePersistencia({ ...props, items: [...props.items] }, id));
  }
  async listarPendientes(): Promise<Pedido[]> {
    const todos = await Promise.all([...this.fotos.keys()].map((id) => this.buscarPorId(UniqueEntityId.desde(id))));
    return todos.filter((p): p is Pedido => p !== null && p.estado !== 'anulado' && p.estado !== 'entregado');
  }
}

const alEntregar: CircuitoDeDespachoPort = { actual: () => Promise.resolve('al_entregar') };

/**
 * ANULAR UN PEDIDO QUE VA EN UNA RUTA LO SACA DE LA RUTA (revisión del 28-11).
 * Antes anular no miraba las rutas: al marcar "Entregada" la boleta salía
 * ante el SII igual, con el stock descontado y el cliente debiendo.
 */
describe('AnularPedidoUseCase · el pedido anulado sale de su ruta', () => {
  async function armar() {
    const rutas = new RutasEnMemoria();
    const pedidos = new PedidosEnMemoria();
    const nuevo = () => {
      const p = Pedido.crear({ clienteId: UniqueEntityId.crear(), fechaEntrega: new Date(2026, 10, 28) });
      p.agregarItem(ItemRemito.crear({ productoId: null, descripcion: 'Pan', cantidad: 10, precioUnitario: Money.desdePesos(100) }));
      return p;
    };
    const [a, b, c] = [nuevo(), nuevo(), nuevo()];
    for (const p of [a, b, c]) await pedidos.guardar(p);
    const ruta = RutaReparto.crear({ nombre: 'Zona sur', fecha: new Date(2026, 10, 28), pedidoIds: [a, b, c].map((p) => p.id.toString()) });
    await rutas.guardar(ruta);
    const documentos = {
      emitirVenta: jest.fn(() => Promise.resolve({ ventaId: UniqueEntityId.crear().toString(), total: 1000 })),
      registrarCobro: jest.fn(),
    };
    const marcar = new MarcarParadaUseCase(rutas, pedidos, documentos, alEntregar);
    return { rutas, pedidos, ruta, a, b, c, documentos, marcar, anular: new AnularPedidoUseCase(pedidos, rutas) };
  }

  it('lo saca de la ruta, y las paradas que siguen suben un lugar', async () => {
    const { rutas, pedidos, ruta, a, b, c, anular } = await armar();

    await anular.execute(b.id.toString());

    const despues = await rutas.buscarPorId(ruta.id);
    expect(despues?.paradas.map((p) => [p.pedidoId.toString(), p.orden])).toEqual([
      [a.id.toString(), 1],
      [c.id.toString(), 2],
    ]);
    expect((await pedidos.buscarPorId(b.id))?.estado).toBe('anulado');
  });

  it('después de anularlo, su boleta ya no puede salir desde la ruta', async () => {
    const { ruta, b, documentos, marcar, anular } = await armar();
    await anular.execute(b.id.toString());

    await expect(
      marcar.execute({ rutaId: ruta.id.toString(), pedidoId: b.id.toString(), estado: 'entregada' }),
    ).rejects.toThrow('no está en esta ruta');
    expect(documentos.emitirVenta).not.toHaveBeenCalled();
  });

  it('si el repartidor ya lo marcó entregado, no se anula', async () => {
    const { rutas, pedidos, ruta, b, anular } = await armar();
    // La parada quedó entregada (por ejemplo, en el mismo momento) y el pedido aún no se releyó.
    await rutas.conCandado(ruta.id, (r) => Promise.resolve(r.marcarParada(b.id.toString(), 'entregada')));

    await expect(anular.execute(b.id.toString())).rejects.toThrow(PedidoYaEntregadoEnLaRutaException);
    expect((await pedidos.buscarPorId(b.id))?.estado).toBe('pendiente');
    expect((await rutas.buscarPorId(ruta.id))?.paradas).toHaveLength(3);
  });

  it('la parada que ya se marcó "no estaba" queda en la ruta, como lo que pasó', async () => {
    const { rutas, ruta, b, anular } = await armar();
    await rutas.conCandado(ruta.id, (r) => Promise.resolve(r.marcarParada(b.id.toString(), 'no_estaba', 'cerrado')));

    await anular.execute(b.id.toString());

    expect((await rutas.buscarPorId(ruta.id))?.paradas.find((p) => p.pedidoId.equals(b.id))?.estado).toBe('no_estaba');
  });

  it('una ruta cerrada no se toca', async () => {
    const { rutas, ruta, b, anular } = await armar();
    await rutas.conCandado(ruta.id, (r) => Promise.resolve(r.cerrar()));

    await anular.execute(b.id.toString());

    expect((await rutas.buscarPorId(ruta.id))?.paradas).toHaveLength(3);
  });
});

describe('MarcarParadaUseCase · un pedido anulado no se entrega', () => {
  it('si un pedido anulado quedó en una ruta, marcarlo "Entregada" no saca su boleta', async () => {
    const rutas = new RutasEnMemoria();
    const pedidos = new PedidosEnMemoria();
    const pedido = Pedido.crear({ clienteId: UniqueEntityId.crear(), fechaEntrega: new Date(2026, 10, 28) });
    pedido.agregarItem(ItemRemito.crear({ productoId: null, descripcion: 'Pan', cantidad: 10, precioUnitario: Money.desdePesos(100) }));
    const ruta = RutaReparto.crear({ nombre: 'Zona sur', fecha: new Date(2026, 10, 28), pedidoIds: [pedido.id.toString()] });
    await rutas.guardar(ruta);
    // Anulado por el camino de antes, sin pasar por la ruta.
    pedido.anular();
    await pedidos.guardar(pedido);
    const documentos = { emitirVenta: jest.fn(), registrarCobro: jest.fn() };
    const marcar = new MarcarParadaUseCase(rutas, pedidos, documentos, alEntregar);

    await expect(
      marcar.execute({ rutaId: ruta.id.toString(), pedidoId: pedido.id.toString(), estado: 'entregada' }),
    ).rejects.toThrow(PedidoAnuladoException);
    expect(documentos.emitirVenta).not.toHaveBeenCalled();
    expect((await rutas.buscarPorId(ruta.id))?.paradas[0].estado).toBe('por_entregar');
  });
});
