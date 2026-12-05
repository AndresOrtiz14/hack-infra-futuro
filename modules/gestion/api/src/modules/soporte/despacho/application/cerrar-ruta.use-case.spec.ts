import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { RutaReparto, type Parada, type RutaRepartoProps } from '../domain/entities/ruta-reparto.entity';
import { RutaRepartoRepository } from '../domain/repositories/ruta-reparto.repository';
import { Pedido } from '../domain/entities/pedido.entity';
import { ItemRemito } from '../domain/entities/item-remito.entity';
import { PedidoRepository } from '../domain/repositories/pedido.repository';
import { DocumentoDePedidoPort, ItemParaDocumentar, VentaDelPedido } from './ports/documento-de-pedido.port';
import { MovimientoDeCajaPort } from './ports/movimiento-de-caja.port';
import { GuiaDePedidoPort } from './ports/guia-de-pedido.port';
import { CircuitoDeDespachoPort } from './ports/circuito-de-despacho.port';
import { CerrarRutaUseCase, claveDelCobroDeLaParada } from './ruta-reparto.use-cases';

/**
 * LAS RUTAS EN MEMORIA, CON LA TRANSACCIÓN DE VERDAD.
 *
 * Guarda una foto de cada ruta y no el objeto: así lo que el caso de uso
 * cambia en memoria no queda guardado hasta que se guarda, y si el trabajo de
 * `conCandado` lanza, la ruta queda como estaba, igual que con el rollback de
 * la base. Sin esto, un test de "si falla queda abierta" pasaría siempre.
 */
class RutasEnMemoria extends RutaRepartoRepository {
  private readonly fotos = new Map<string, RutaRepartoProps>();

  guardar(ruta: RutaReparto): Promise<void> {
    this.fotos.set(ruta.id.toString(), foto(ruta));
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

  listarDelDia(): Promise<RutaReparto[]> {
    return Promise.all([...this.fotos.keys()].map(async (id) => (await this.buscarPorId(UniqueEntityId.desde(id))) as RutaReparto));
  }
}

function foto(ruta: RutaReparto): RutaRepartoProps {
  return copia({
    nombre: ruta.nombre,
    fecha: ruta.fecha,
    estado: ruta.estado,
    repartidorId: ruta.repartidorId,
    paradas: ruta.paradas as Parada[],
  });
}

function copia(props: RutaRepartoProps): RutaRepartoProps {
  return {
    ...props,
    fecha: new Date(props.fecha.getTime()),
    paradas: props.paradas.map((p) => ({ ...p, devoluciones: p.devoluciones.map((d) => ({ ...d })) })),
  };
}

class PedidosEnMemoria extends PedidoRepository {
  readonly filas = new Map<string, Pedido>();
  guardar(pedido: Pedido): Promise<void> {
    this.filas.set(pedido.id.toString(), pedido);
    return Promise.resolve();
  }
  buscarPorId(id: UniqueEntityId): Promise<Pedido | null> {
    return Promise.resolve(this.filas.get(id.toString()) ?? null);
  }
  listarPendientes(): Promise<Pedido[]> {
    return Promise.resolve([...this.filas.values()]);
  }
}

/**
 * Las ventas y sus cobros, como tesorería: el cobro con una clave que ya se usó
 * devuelve el de antes, y a la venta no se le imputa más de lo que vale.
 */
class VentasEnMemoria extends DocumentoDePedidoPort {
  /** El total de cada venta. Lo que no está acá no es una venta (una guía). */
  readonly totales = new Map<string, number>();
  readonly cobros = new Map<string, { ventaId: string; monto: number; medioPago: string }>();
  /** Si viene, el próximo cobro de esa venta falla con este error. */
  readonly fallaLaProxima = new Map<string, Error>();

  emitirVenta(_: { clienteId: string; items: ItemParaDocumentar[]; clave?: string }): Promise<VentaDelPedido> {
    return Promise.reject(new Error('no se emite al cerrar'));
  }

  registrarCobro(input: { ventaId: string; monto: number; medioPago: string; clave?: string }): Promise<{ imputado: number }> {
    const error = this.fallaLaProxima.get(input.ventaId);
    if (error !== undefined) {
      this.fallaLaProxima.delete(input.ventaId);
      return Promise.reject(error);
    }
    const total = this.totales.get(input.ventaId);
    if (total === undefined) return Promise.resolve({ imputado: 0 });
    const clave = input.clave ?? UniqueEntityId.crear().toString();
    const previo = this.cobros.get(clave);
    if (previo !== undefined) return Promise.resolve({ imputado: previo.monto });
    const imputado = Math.min(input.monto, total);
    this.cobros.set(clave, { ventaId: input.ventaId, monto: imputado, medioPago: input.medioPago });
    return Promise.resolve({ imputado });
  }
}

/** La caja: una referencia que ya entró no entra de nuevo. */
class CajaEnMemoria extends MovimientoDeCajaPort {
  readonly movimientos = new Map<string, { delta: number; medioPago?: string }>();
  registrar(input: { delta: number; medioPago?: string; referenciaId?: string }): Promise<void> {
    const referencia = input.referenciaId ?? UniqueEntityId.crear().toString();
    if (!this.movimientos.has(referencia)) this.movimientos.set(referencia, { delta: input.delta, medioPago: input.medioPago });
    return Promise.resolve();
  }
}

const circuito = (actual: 'al_entregar' | 'con_guia'): CircuitoDeDespachoPort => ({ actual: () => Promise.resolve(actual) });

function pedidoCon(precio: number, documentoId: string | null): Pedido {
  const pedido = Pedido.crear({ clienteId: UniqueEntityId.crear(), fechaEntrega: new Date(2026, 10, 28) });
  pedido.agregarItem(ItemRemito.crear({ productoId: null, descripcion: 'Pan', cantidad: 10, precioUnitario: Money.desdePesos(precio) }));
  if (documentoId !== null) pedido.entregar(UniqueEntityId.desde(documentoId));
  return pedido;
}

/**
 * LA RUTA SE CIERRA DESPUÉS DE RENDIR (S36 y S44, auditoría del 12-11). Antes
 * se guardaba cerrada y recién después entraba la plata: si un cobro fallaba,
 * la ruta quedaba cerrada con lo cobrado en la puerta afuera de la caja, y ya
 * no se podía volver a rendir.
 */
describe('CerrarRutaUseCase · primero la plata, al final la ruta cerrada', () => {
  async function armar(circuitoActual: 'al_entregar' | 'con_guia' = 'al_entregar') {
    const rutas = new RutasEnMemoria();
    const pedidos = new PedidosEnMemoria();
    const ventas = new VentasEnMemoria();
    const caja = new CajaEnMemoria();
    const guias = {
      despachar: jest.fn((_: string) => Promise.resolve()),
      devolver: jest.fn((_: string) => Promise.resolve()),
      devolverParcial: jest.fn((_: Parameters<GuiaDePedidoPort['devolverParcial']>[0]) => Promise.resolve()),
    };
    const ventaA = UniqueEntityId.crear().toString();
    const ventaB = UniqueEntityId.crear().toString();
    const pedidoA = pedidoCon(1000, ventaA);
    const pedidoB = pedidoCon(500, ventaB);
    const pedidoC = pedidoCon(800, null);
    for (const p of [pedidoA, pedidoB, pedidoC]) await pedidos.guardar(p);
    ventas.totales.set(ventaA, 10000);
    ventas.totales.set(ventaB, 5000);
    const ruta = RutaReparto.crear({
      nombre: 'Zona sur',
      fecha: new Date(2026, 10, 28),
      pedidoIds: [pedidoA, pedidoB, pedidoC].map((p) => p.id.toString()),
    });
    ruta.marcarParada(pedidoA.id.toString(), 'entregada', null, { monto: 10000, medioPago: 'efectivo' });
    ruta.marcarParada(pedidoB.id.toString(), 'entregada', null, { monto: 5000, medioPago: 'transferencia' });
    await rutas.guardar(ruta);
    const caso = new CerrarRutaUseCase(rutas, caja, pedidos, ventas, guias, circuito(circuitoActual));
    return { rutas, ventas, caja, guias, ruta, caso, ventaA, ventaB, pedidoA, pedidoB, pedidoC };
  }

  /** Todo lo que entró por la rendición: lo imputado a las ventas más lo suelto. */
  function entro(ventas: VentasEnMemoria, caja: CajaEnMemoria): number {
    const imputado = [...ventas.cobros.values()].reduce((suma, c) => suma + c.monto, 0);
    const suelto = [...caja.movimientos.values()].reduce((suma, m) => suma + m.delta, 0);
    return imputado + suelto;
  }

  it('si un cobro falla, la ruta sigue abierta y el reintento rinde todo una sola vez', async () => {
    const { rutas, ventas, caja, ruta, caso, ventaB } = await armar();
    ventas.fallaLaProxima.set(ventaB, new Error('se cortó la conexión con la base'));

    await expect(caso.execute(ruta.id.toString())).rejects.toThrow('se cortó');
    expect((await rutas.buscarPorId(ruta.id))?.estado).toBe('en_calle');

    const rendicion = await caso.execute(ruta.id.toString());

    expect((await rutas.buscarPorId(ruta.id))?.estado).toBe('cerrada');
    expect(rendicion.total).toBe(15000);
    // Cada cobro una vez, con la clave de su parada, y nada suelto de más.
    expect(ventas.cobros.size).toBe(2);
    expect(entro(ventas, caja)).toBe(15000);
  });

  it('cada cobro lleva la clave de su parada', async () => {
    const { ventas, ruta, caso, pedidoA, pedidoB } = await armar();

    await caso.execute(ruta.id.toString());

    expect([...ventas.cobros.keys()].sort()).toEqual(
      [claveDelCobroDeLaParada(ruta.id.toString(), pedidoA.id.toString()), claveDelCobroDeLaParada(ruta.id.toString(), pedidoB.id.toString())].sort(),
    );
  });

  it('lo cobrado de más que la boleta entra suelto, y la ruta se cierra', async () => {
    // La promo dejó la boleta en $9.000 y el repartidor cobró los $10.000 del pedido.
    const { rutas, ventas, caja, ruta, caso, ventaA } = await armar();
    ventas.totales.set(ventaA, 9000);

    await caso.execute(ruta.id.toString());

    expect((await rutas.buscarPorId(ruta.id))?.estado).toBe('cerrada');
    expect([...ventas.cobros.values()].find((c) => c.ventaId === ventaA)?.monto).toBe(9000);
    expect([...caja.movimientos.values()]).toEqual([{ delta: 1000, medioPago: 'efectivo' }]);
    expect(entro(ventas, caja)).toBe(15000);
  });

  it('con guía, si una guía no se puede devolver, la ruta sigue abierta y la plata no se pierde al reintentar', async () => {
    const { rutas, ventas, caja, guias, ruta, caso } = await armar('con_guia');
    guias.devolver.mockRejectedValueOnce(new Error('se cortó'));

    await expect(caso.execute(ruta.id.toString())).rejects.toThrow('se cortó');
    expect((await rutas.buscarPorId(ruta.id))?.estado).toBe('en_calle');

    await caso.execute(ruta.id.toString());

    expect((await rutas.buscarPorId(ruta.id))?.estado).toBe('cerrada');
    expect(entro(ventas, caja)).toBe(15000);
  });

  it('con guía, lo cobrado contra la guía entra suelto: la guía no es una venta', async () => {
    const { ventas, caja, ruta, caso, ventaA, ventaB } = await armar('con_guia');
    // Las dos paradas quedaron atadas a su guía, no a una venta.
    ventas.totales.delete(ventaA);
    ventas.totales.delete(ventaB);

    await caso.execute(ruta.id.toString());

    expect(ventas.cobros.size).toBe(0);
    expect([...caja.movimientos.values()].sort((a, b) => b.delta - a.delta)).toEqual([
      { delta: 10000, medioPago: 'efectivo' },
      { delta: 5000, medioPago: 'transferencia' },
    ]);
  });

  it('lo que quedó por entregar vuelve como no entregado al cerrar', async () => {
    const { rutas, ruta, caso, pedidoC } = await armar();

    const rendicion = await caso.execute(ruta.id.toString());

    expect(rendicion.noEstaba).toBe(1);
    const cerrada = await rutas.buscarPorId(ruta.id);
    expect(cerrada?.paradas.find((p) => p.pedidoId.equals(pedidoC.id))?.estado).toBe('no_estaba');
  });

  it('una ruta ya cerrada no se vuelve a rendir', async () => {
    const { ventas, ruta, caso } = await armar();
    await caso.execute(ruta.id.toString());
    const cobros = ventas.cobros.size;

    await expect(caso.execute(ruta.id.toString())).rejects.toThrow('ya se cerró');
    expect(ventas.cobros.size).toBe(cobros);
  });
});
