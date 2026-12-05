import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RepartidoresPort } from './ports/repartidores.port';
import { Pedido } from '../domain/entities/pedido.entity';
import { PedidoRepository } from '../domain/repositories/pedido.repository';
import { RutaRepartoRepository } from '../domain/repositories/ruta-reparto.repository';
import { ItemRemitoInput, itemRemitoDesde } from './item-remito.input';
import {
  PedidoNoEncontradoException,
  ProductoApagadoEnElLocalDelPedidoException,
  RenglonSinPrecioException,
} from '../despacho.exceptions';
import { ProductoApagadoEnElLocalPort } from './ports/producto-apagado-en-el-local.port';
import { PreciosDelCatalogoPort, cantidadesPorProducto } from './ports/precios-del-catalogo.port';

export interface PedidoDTO {
  id: string;
  clienteId: string;
  fechaEntrega: string;
  estado: string;
  notas: string | null;
  documentoId: string | null;
  /** A dónde se lleva, o `null` si va a la dirección de la ficha del cliente. */
  direccionEntrega: string | null;
  /** El teléfono al que se llama si nadie abre. */
  telefonoContacto: string | null;
  /** Quién lo lleva. `null` mientras no salió. */
  repartidorId: string | null;
  items: Array<{
    id: string;
    productoId: string | null;
    descripcion: string;
    cantidad: number;
    precioUnitario: number | null;
  }>;
  /** Lo que suma el pedido, para que el repartidor sepa cuánto va a cobrar. */
  total: number;
}

function aDTO(pedido: Pedido): PedidoDTO {
  const items = pedido.items.map((i) => ({
    id: i.id.toString(),
    productoId: i.productoId?.toString() ?? null,
    descripcion: i.descripcion,
    cantidad: i.cantidad,
    precioUnitario: i.precioUnitario?.pesos ?? null,
  }));
  return {
    id: pedido.id.toString(),
    clienteId: pedido.clienteId.toString(),
    fechaEntrega: pedido.fechaEntrega.toISOString().slice(0, 10),
    estado: pedido.estado,
    notas: pedido.notas,
    documentoId: pedido.documentoId?.toString() ?? null,
    direccionEntrega: pedido.direccionEntrega,
    telefonoContacto: pedido.telefonoContacto,
    repartidorId: pedido.repartidorId?.toString() ?? null,
    items,
    total: items.reduce((suma, i) => suma + (i.precioUnitario ?? 0) * i.cantidad, 0),
  };
}

/** Toma el pedido con todo lo que el cliente pidió, en una sola llamada. */
export class TomarPedidoUseCase {
  constructor(
    private readonly pedidos: PedidoRepository,
    /** Para tomar el precio de lista de lo que se anotó sin precio. */
    private readonly precios?: PreciosDelCatalogoPort,
    /** Para no tomar un pedido con lo que está apagado en este local. */
    private readonly apagados?: ProductoApagadoEnElLocalPort,
  ) {}

  async execute(input: {
    clienteId: string;
    fechaEntrega: string;
    notas?: string | null;
    /** A dónde se lleva, cuando no es la dirección de la ficha. */
    direccionEntrega?: string | null;
    telefonoContacto?: string | null;
    items: ItemRemitoInput[];
  }): Promise<{ id: string }> {
    // LO APAGADO EN ESTE LOCAL (revisión del 24-10): la boleta del reparto no
    // va a salir, así que se dice ahora y no con el repartidor en la puerta.
    if (this.apagados !== undefined) {
      const ids = input.items.flatMap((i) => (i.productoId ? [i.productoId] : []));
      const [apagado] = ids.length === 0 ? [] : await this.apagados.apagados(ids);
      if (apagado !== undefined) throw new ProductoApagadoEnElLocalDelPedidoException(apagado);
    }
    const pedido = Pedido.crear({
      clienteId: UniqueEntityId.desde(input.clienteId),
      // Mediodía y no medianoche: una fecha sin hora parseada como UTC retrocede
      // un día en Chile, y el pedido aparecería para el día anterior.
      fechaEntrega: new Date(`${input.fechaEntrega}T12:00:00`),
      notas: input.notas ?? null,
      direccionEntrega: input.direccionEntrega ?? null,
      telefonoContacto: input.telefonoContacto ?? null,
    });
    // EL PRECIO SE FIJA AL TOMAR EL PEDIDO. Lo anotado sin precio toma el del
    // mostrador para ese cliente: el pactado con él si lo hay, si no el escalón
    // mayorista por lo que lleva de ese producto, y si no el de lista. Un
    // renglón escrito a mano sin precio no se acepta, porque después la
    // boleta del reparto salía con ese renglón a $0.
    const sinPrecio = input.items.filter((i) => i.precioUnitario == null);
    const delCatalogo =
      this.precios === undefined || sinPrecio.length === 0
        ? new Map<string, { precio: number }>()
        : await this.precios.datosDe(
            sinPrecio.flatMap((i) => (i.productoId ? [i.productoId] : [])),
            { clienteId: input.clienteId, cantidades: cantidadesPorProducto(input.items) },
          );
    for (const item of input.items) {
      const precioUnitario =
        item.precioUnitario ?? (item.productoId ? delCatalogo.get(item.productoId)?.precio : undefined) ?? null;
      if (this.precios !== undefined && (precioUnitario === null || precioUnitario <= 0)) {
        throw new RenglonSinPrecioException(item.descripcion);
      }
      pedido.agregarItem(itemRemitoDesde({ ...item, precioUnitario }));
    }
    await this.pedidos.guardar(pedido);
    return { id: pedido.id.toString() };
  }
}

/** Los que hay que entregar, del día más cercano al más lejano. */
export class ListarPedidosPendientesUseCase {
  constructor(private readonly pedidos: PedidoRepository) {}

  async execute(): Promise<PedidoDTO[]> {
    return (await this.pedidos.listarPendientes()).map(aDTO);
  }
}

export class ConsultarPedidoUseCase {
  constructor(private readonly pedidos: PedidoRepository) {}

  async execute(id: string): Promise<PedidoDTO> {
    const pedido = await this.pedidos.buscarPorId(UniqueEntityId.desde(id));
    if (pedido === null) {
      throw new PedidoNoEncontradoException(id);
    }
    return aDTO(pedido);
  }
}

/** Lo armaron en el depósito y está listo para subir al camión. */
export class PrepararPedidoUseCase {
  constructor(private readonly pedidos: PedidoRepository) {}

  async execute(id: string): Promise<void> {
    const pedido = await this.buscar(id);
    pedido.preparar();
    await this.pedidos.guardar(pedido);
  }

  private async buscar(id: string): Promise<Pedido> {
    const pedido = await this.pedidos.buscarPorId(UniqueEntityId.desde(id));
    if (pedido === null) {
      throw new PedidoNoEncontradoException(id);
    }
    return pedido;
  }
}

/**
 * Se entregó, atado al documento que lo respalda.
 *
 * El documento (venta o guía) lo crea quien llama, no este caso de uso: el
 * pedido no sabe —ni tiene por qué— si ese cliente se factura o se le hace
 * guía. Acá solo se cierra el circuito y queda el vínculo para poder explicar
 * después de dónde salió esa venta.
 */
/**
 * SALIÓ CON ALGUIEN.
 *
 * Es lo que le faltaba al reparto de barrio: sin esto, el pedido que salía en
 * la moto seguía figurando como pendiente y el que atendía el teléfono no tenía
 * cómo contestar "va en camino" ni saber cuántos había dando vueltas.
 */
export class DespacharPedidoUseCase {
  constructor(private readonly pedidos: PedidoRepository) {}

  async execute(input: { id: string; repartidorId: string }): Promise<void> {
    const pedido = await this.pedidos.buscarPorId(UniqueEntityId.desde(input.id));
    if (pedido === null) {
      throw new PedidoNoEncontradoException(input.id);
    }
    pedido.despachar(UniqueEntityId.desde(input.repartidorId));
    await this.pedidos.guardar(pedido);
  }
}

export class EntregarPedidoUseCase {
  constructor(private readonly pedidos: PedidoRepository) {}

  async execute(input: { id: string; documentoId?: string | null }): Promise<void> {
    const pedido = await this.pedidos.buscarPorId(UniqueEntityId.desde(input.id));
    if (pedido === null) {
      throw new PedidoNoEncontradoException(input.id);
    }
    // Sin documento: lo retiró el cliente y la boleta se hace en Vender.
    const documento =
      input.documentoId == null || input.documentoId === ''
        ? null
        : UniqueEntityId.desde(input.documentoId);
    pedido.entregar(documento);
    await this.pedidos.guardar(pedido);
  }
}

/**
 * ANULAR UN PEDIDO LO SACA DE SU RUTA (revisión del 28-11-2026). Antes anular
 * no miraba las rutas: el pedido seguía de parada, al marcarlo "Entregada"
 * salía la boleta ante el SII (con el stock descontado y el cliente debiendo)
 * y la parada quedaba sin poder marcarse; con guía, "Salió el camión" le
 * emitía la guía y se cortaba ahí.
 *
 * Primero se revisa que se pueda anular, después se saca de cada ruta abierta
 * con la ruta tomada, y al final se guarda anulado. Si en el medio el
 * repartidor ya lo marcó entregado, la ruta lo dice y no se anula.
 */
export class AnularPedidoUseCase {
  constructor(
    private readonly pedidos: PedidoRepository,
    /** Opcional: sin rutas, anular no mira dónde va el pedido. */
    private readonly rutas?: RutaRepartoRepository,
  ) {}

  async execute(id: string): Promise<void> {
    const pedido = await this.pedidos.buscarPorId(UniqueEntityId.desde(id));
    if (pedido === null) {
      throw new PedidoNoEncontradoException(id);
    }
    pedido.anular();
    if (this.rutas?.rutasAbiertasCon !== undefined) {
      for (const rutaId of await this.rutas.rutasAbiertasCon(pedido.id)) {
        await this.rutas.conCandado(rutaId, (ruta) => Promise.resolve(ruta.sacarPedido(pedido.id.toString())));
      }
    }
    await this.pedidos.guardar(pedido);
  }
}

/** La gente a la que se le puede dar el pedido para que lo lleve. */
export class ListarRepartidoresUseCase {
  constructor(private readonly repartidores: RepartidoresPort) {}

  async execute(): Promise<Array<{ id: string; nombre: string }>> {
    return this.repartidores.activos();
  }
}
