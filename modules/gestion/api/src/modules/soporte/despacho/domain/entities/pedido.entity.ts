import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ItemRemito } from './item-remito.entity';
import { ErrorDeDespacho } from '../../despacho.exceptions';

/**
 * Por dónde va el pedido.
 *
 * `preparado` existe y no es un lujo: en una distribuidora lo arma una persona
 * en el depósito y lo entrega otra en el camión, y sin ese estado no hay forma
 * de saber qué falta armar.
 *
 * `en_camino` es el del reparto de barrio: el pedido salió con alguien y
 * todavía no volvió la plata. Mientras no exista ese estado, el que atiende el
 * teléfono no puede contestar "va en camino" ni saber cuántos pedidos hay
 * dando vueltas en la calle un viernes a las once de la noche.
 */
export const ESTADOS_PEDIDO = [
  'pendiente',
  'preparado',
  'en_camino',
  'entregado',
  'anulado',
] as const;
export type EstadoPedido = (typeof ESTADOS_PEDIDO)[number];

export class TransicionDePedidoInvalidaException extends ErrorDeDespacho {
  readonly code = 'TRANSICION_DE_PEDIDO_INVALIDA';

  constructor(desde: EstadoPedido, hacia: EstadoPedido) {
    super(`Un pedido ${desde} no puede pasar a ${hacia}.`);
  }
}

export class PedidoSinItemsException extends ErrorDeDespacho {
  readonly code = 'PEDIDO_SIN_ITEMS';

  constructor() {
    super('Un pedido sin nada adentro no se puede preparar ni entregar.');
  }
}

export interface PedidoProps {
  clienteId: UniqueEntityId;
  /** El día en que se entrega. Es lo que ordena la hoja de ruta del repartidor. */
  fechaEntrega: Date;
  estado: EstadoPedido;
  items: ItemRemito[];
  notas: string | null;
  /** La venta o guía en la que terminó, cuando se entregó. */
  documentoId: UniqueEntityId | null;
  /**
   * A DÓNDE SE LLEVA, cuando no es la dirección de la ficha del cliente.
   *
   * El pedido de barrio entra por teléfono de alguien que no está en ninguna
   * ficha: dice su calle y su número y corta. Obligar a crear un cliente para
   * anotar una dirección es trabajo que nadie hace un viernes a las once, así
   * que la dirección vive en el pedido. `null` = se usa la de la ficha.
   */
  direccionEntrega: string | null;
  /** El teléfono al que se llama si nadie abre. Es la mitad del reparto. */
  telefonoContacto: string | null;
  /** Quién lo lleva. `null` mientras no salió. */
  repartidorId: UniqueEntityId | null;
}

/**
 * Un pedido tomado para entregar después.
 *
 * NO toca stock: es una promesa, no mercadería que salió. El stock se mueve
 * cuando el pedido se convierte en guía o en venta, que es cuando la mercadería
 * sale de verdad.
 */
export class Pedido extends AggregateRoot<PedidoProps> {
  private constructor(props: PedidoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(datos: {
    clienteId: UniqueEntityId;
    fechaEntrega: Date;
    notas?: string | null;
    direccionEntrega?: string | null;
    telefonoContacto?: string | null;
  }): Pedido {
    const limpiar = (valor?: string | null) =>
      (valor ?? '').trim() === '' ? null : (valor as string).trim();
    return new Pedido({
      clienteId: datos.clienteId,
      fechaEntrega: datos.fechaEntrega,
      estado: 'pendiente',
      items: [],
      notas: limpiar(datos.notas),
      documentoId: null,
      direccionEntrega: limpiar(datos.direccionEntrega),
      telefonoContacto: limpiar(datos.telefonoContacto),
      repartidorId: null,
    });
  }

  static desdePersistencia(props: PedidoProps, id: UniqueEntityId): Pedido {
    return new Pedido(props, id);
  }

  get clienteId(): UniqueEntityId {
    return this.props.clienteId;
  }

  get fechaEntrega(): Date {
    return this.props.fechaEntrega;
  }

  get estado(): EstadoPedido {
    return this.props.estado;
  }

  get items(): ReadonlyArray<ItemRemito> {
    return this.props.items;
  }

  get notas(): string | null {
    return this.props.notas;
  }

  get documentoId(): UniqueEntityId | null {
    return this.props.documentoId;
  }

  /** A dónde se lleva, o `null` si va a la dirección de la ficha del cliente. */
  get direccionEntrega(): string | null {
    return this.props.direccionEntrega;
  }

  get telefonoContacto(): string | null {
    return this.props.telefonoContacto;
  }

  /** Quién lo lleva. `null` mientras no salió. */
  get repartidorId(): UniqueEntityId | null {
    return this.props.repartidorId;
  }

  /**
   * SALIÓ CON ALGUIEN.
   *
   * Queda quién lo lleva, que es lo que permite contestar el teléfono ("va en
   * camino con Juan") y saber a quién cobrarle la plata cuando vuelva.
   *
   * Se puede despachar desde `pendiente`: el mostrador chico arma el pedido y
   * lo manda en el mismo acto, y obligarlo a marcar "preparado" antes sería un
   * paso de más que nadie va a dar un viernes con el teléfono sonando.
   */
  despachar(repartidorId: UniqueEntityId): void {
    if (this.props.estado !== 'pendiente' && this.props.estado !== 'preparado') {
      throw new TransicionDePedidoInvalidaException(this.props.estado, 'en_camino');
    }
    if (this.props.items.length === 0) {
      throw new PedidoSinItemsException();
    }
    this.props.estado = 'en_camino';
    this.props.repartidorId = repartidorId;
  }

  /** Solo mientras esté pendiente: un pedido que ya se armó no cambia sin volver atrás. */
  agregarItem(item: ItemRemito): void {
    this.exigirEstado('pendiente', 'pendiente');
    this.props.items.push(item);
  }

  quitarItem(itemId: UniqueEntityId): void {
    this.exigirEstado('pendiente', 'pendiente');
    this.props.items = this.props.items.filter((i) => !i.id.equals(itemId));
  }

  preparar(): void {
    this.exigirEstado('pendiente', 'preparado');
    if (this.props.items.length === 0) {
      throw new PedidoSinItemsException();
    }
    this.props.estado = 'preparado';
  }

  /**
   * Se entregó, y quedó atado al documento que lo respalda.
   *
   * Se puede entregar directo desde `pendiente`: el mostrador chico arma y
   * entrega en el mismo acto, y obligarlo a marcar "preparado" antes sería un
   * paso de más que nadie va a dar.
   *
   * `documentoId` en `null` es la entrega sin papel propio: el que pasa a
   * retirar por el mostrador paga ahí y la boleta sale de Vender.
   */
  entregar(documentoId: UniqueEntityId | null): void {
    if (
      this.props.estado !== 'pendiente' &&
      this.props.estado !== 'preparado' &&
      this.props.estado !== 'en_camino'
    ) {
      throw new TransicionDePedidoInvalidaException(this.props.estado, 'entregado');
    }
    if (this.props.items.length === 0) {
      throw new PedidoSinItemsException();
    }
    this.props.estado = 'entregado';
    // Sin documento cuando lo retira el cliente en el mostrador: la boleta se
    // hace en Vender, con el cliente adelante. Antes el pedido se quedaba "en
    // camino" para siempre, con Anular como única salida.
    this.props.documentoId = documentoId;
  }

  anular(): void {
    if (this.props.estado === 'entregado') {
      throw new TransicionDePedidoInvalidaException('entregado', 'anulado');
    }
    this.props.estado = 'anulado';
  }

  private exigirEstado(requerido: EstadoPedido, hacia: EstadoPedido): void {
    if (this.props.estado !== requerido) {
      throw new TransicionDePedidoInvalidaException(this.props.estado, hacia);
    }
  }
}
