import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { RemitoAnulado } from '../events/remito-anulado.event';
import { ItemRemitoDespachado, RemitoEmitido } from '../events/remito-emitido.event';
import { RemitoFacturado } from '../events/remito-facturado.event';
import {
  ItemRemitoNoEncontradoException,
  NumeroRemitoInvalidoException,
  RemitoNoAnulableException,
  RemitoNoFacturableException,
  RemitoSinItemsException,
  RemitoYaEmitidoException,
} from '../../despacho.exceptions';
import { EstadoRemito } from '../value-objects/estado-remito.vo';
import { ItemRemito } from './item-remito.entity';

export interface RemitoProps {
  /** Referencia por id al módulo de clientes (nunca la entidad). */
  clienteId: UniqueEntityId;
  /** Fecha comercial del despacho; la entrega quien llama (reloj nunca implícito). */
  fecha: Date;
  items: ItemRemito[];
  estado: EstadoRemito;
  /** Venta que lo facturó (módulo ventas, referencia por id). Null hasta marcarFacturado (RN-08). */
  ventaId: UniqueEntityId | null;
  /** Correlativo interno del tenant; lo asigna application al emitir con proximoNumero() (RN-06). Null en borrador. */
  numero: number | null;
}

export interface CrearRemito {
  clienteId: UniqueEntityId;
  fecha: Date;
  items?: ItemRemito[];
}

/**
 * Agregado raíz del despacho: el remito / guía de despacho (en Chile, DTE 52).
 * Solo lo usan los rubros con `usaRemitos` (bodega, verdulería).
 *
 * Ciclo de vida: borrador → emitido → facturado, con anulación solo desde
 * emitido. DECISIÓN: el circuito de recepción (estados volvio/recibido del
 * proyecto hermano argentino) NO se porta — acá el ciclo es simple (spec.md).
 *
 * El stock NO se toca acá: inventario escucha remito.emitido (descuenta) y
 * remito.anulado (repone). El remito puede salir sin valorizar y ponerle
 * precio recién al facturar (RN-04).
 */
export class Remito extends AggregateRoot<RemitoProps> {
  private constructor(props: RemitoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** Crea un remito en borrador. Sin evento: para el negocio recién "pasa algo" al emitir. */
  static crear(datos: CrearRemito): Remito {
    return new Remito({
      clienteId: datos.clienteId,
      fecha: datos.fecha,
      items: [...(datos.items ?? [])],
      estado: EstadoRemito.BORRADOR,
      ventaId: null,
      numero: null,
    });
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones de transición. */
  static desdePersistencia(props: RemitoProps, id: UniqueEntityId): Remito {
    return new Remito({ ...props, items: [...props.items] }, id);
  }

  get clienteId(): UniqueEntityId {
    return this.props.clienteId;
  }

  get fecha(): Date {
    return this.props.fecha;
  }

  get items(): ReadonlyArray<ItemRemito> {
    return [...this.props.items];
  }

  get estado(): EstadoRemito {
    return this.props.estado;
  }

  get ventaId(): UniqueEntityId | null {
    return this.props.ventaId;
  }

  get numero(): number | null {
    return this.props.numero;
  }

  /** RN-10: todos los ítems tienen precio (un remito sin ítems está trivialmente valorizado). */
  estaValorizado(): boolean {
    return this.props.items.every((item) => item.estaValorizado());
  }

  /**
   * RN-10: total = suma de subtotales, SOLO si todos los ítems están
   * valorizados; con alguno sin precio devuelve null (un total parcial mentiría).
   */
  total(): Money | null {
    if (!this.estaValorizado()) {
      return null;
    }
    return this.props.items.reduce(
      (acumulado, item) => acumulado.sumar(item.subtotal() as Money),
      Money.cero(),
    );
  }

  /** RN-01: solo en borrador. */
  agregarItem(item: ItemRemito): void {
    this.asegurarBorrador();
    this.props.items.push(item);
  }

  /** RN-01: solo en borrador. */
  quitarItem(itemId: UniqueEntityId): void {
    this.asegurarBorrador();
    const indice = this.props.items.findIndex((item) => item.id.equals(itemId));
    if (indice === -1) {
      throw new ItemRemitoNoEncontradoException(itemId.toString());
    }
    this.props.items.splice(indice, 1);
  }

  /**
   * Emite el remito: exige borrador (RN-06), al menos 1 ítem (RN-05) y un
   * correlativo entero positivo (RN-06) que application obtiene de
   * RemitoRepository.proximoNumero(). Registra `remito.emitido`, que inventario
   * escucha para descontar stock (RN-07).
   */
  emitir(numero: number): void {
    this.asegurarBorrador();
    if (this.props.items.length === 0) {
      throw new RemitoSinItemsException(this.id.toString());
    }
    if (!Number.isInteger(numero) || numero <= 0) {
      throw new NumeroRemitoInvalidoException(numero);
    }
    this.props.estado = EstadoRemito.EMITIDO;
    this.props.numero = numero;
    this.record(
      new RemitoEmitido(
        this.id.toString(),
        this.props.clienteId.toString(),
        numero,
        this.itemsDespachados(),
        this.props.items.map((item, indice) => ({
          numeroLinea: indice + 1,
          productoId: item.productoId?.toString() ?? null,
          descripcion: item.descripcion,
          cantidad: item.cantidad,
          precioUnitarioBruto: item.precioUnitario?.pesos ?? null,
        })),
      ),
    );
  }

  /**
   * Marca el remito como facturado por una venta: solo desde emitido (RN-08).
   * Registra `remito.facturado`. Desde acá el remito ya no se anula (RN-09):
   * la reversa pasa por anular la venta.
   */
  marcarFacturado(ventaId: UniqueEntityId): void {
    if (!this.props.estado.esEmitido()) {
      throw new RemitoNoFacturableException(this.id.toString(), this.props.estado.codigo);
    }
    this.props.estado = EstadoRemito.FACTURADO;
    this.props.ventaId = ventaId;
    this.record(
      new RemitoFacturado(this.id.toString(), ventaId.toString(), this.props.numero as number),
    );
  }

  /**
   * Anula el remito: solo uno emitido (RN-09). Un facturado NO se anula
   * (RemitoNoAnulableException); un borrador se descarta, no se anula.
   * Registra `remito.anulado`, que inventario escucha para reponer stock.
   */
  anular(): void {
    if (!this.props.estado.esEmitido()) {
      throw new RemitoNoAnulableException(this.id.toString(), this.props.estado.codigo);
    }
    this.props.estado = EstadoRemito.ANULADO;
    this.record(
      new RemitoAnulado(this.id.toString(), this.props.numero as number, this.itemsDespachados()),
    );
  }

  private asegurarBorrador(): void {
    if (!this.props.estado.esBorrador()) {
      throw new RemitoYaEmitidoException(this.id.toString(), this.props.estado.codigo);
    }
  }

  /** Payload plano de ítems para los eventos que mueve stock (emitir / anular). */
  private itemsDespachados(): ItemRemitoDespachado[] {
    return this.props.items.map((item) => ({
      productoId: item.productoId?.toString() ?? null,
      cantidad: item.cantidad,
    }));
  }
}
