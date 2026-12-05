import { Entity } from '@shared/domain/entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TipoMovimiento } from '../value-objects/tipo-movimiento.vo';
import { MotivoMovimiento } from '../value-objects/motivo-movimiento.vo';
import { CantidadMovimientoInvalidaException } from '../../inventario.exceptions';
import { CantidadStockInvalidaException } from '../../inventario.exceptions';

interface MovimientoStockProps {
  /** Producto cuyo stock se movió (referencia por id al módulo catálogo). */
  productoId: UniqueEntityId;
  tipo: TipoMovimiento;
  /** Magnitud del delta, siempre > 0 (el signo lo da el tipo). */
  cantidad: number;
  motivo: MotivoMovimiento;
  /**
   * Snapshot del stock DESPUÉS del movimiento, para leer el historial sin
   * recalcular. Normalmente ≥ 0, PERO puede quedar negativo cuando el
   * movimiento es una salida por venta con `permitirNegativo` (RN-02,
   * spec.md de inventario): el registro debe reflejar fielmente el saldo
   * real, negativo incluido, no recortarlo a 0.
   */
  cantidadResultante: number;
  /** Momento en que se registró el movimiento. */
  occurredOn: Date;
  /**
   * Id del documento origen (compra, comprobante de venta, remito…), null en
   * movimientos manuales (ajuste/entrada/salida vía HTTP directo). Es la base
   * de la idempotencia: un handler de evento la fija antes de aplicar el
   * movimiento y `MovimientoStockRepository.existeConReferencia` la consulta
   * para no duplicar stock si el bus reentrega el mismo evento (camino rápido
   * + outbox, ver `DomainEventBus`).
   */
  referenciaId: string | null;
}

/**
 * Entidad hija de StockProducto: el registro inmutable de UN cambio de stock.
 * Espeja MovimientoStock de la referencia Django (tipo, cantidad,
 * stock_resultante, fecha, descripcion→motivo). Nunca se crea suelto: siempre
 * lo produce un método del agregado, garantizando la trazabilidad total.
 */
export class MovimientoStock extends Entity<MovimientoStockProps> {
  private constructor(props: MovimientoStockProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(props: {
    productoId: UniqueEntityId;
    tipo: TipoMovimiento;
    cantidad: number;
    motivo: MotivoMovimiento;
    cantidadResultante: number;
    referenciaId?: string | null;
  }): MovimientoStock {
    if (!Number.isFinite(props.cantidad) || props.cantidad <= 0) {
      throw new CantidadMovimientoInvalidaException(props.cantidad);
    }
    // RN-02: cantidadResultante SÍ puede ser negativa (venta con
    // permitirNegativo) — solo se rechaza si no es un número finito. Quien
    // decide si el negativo es válido es `StockProducto.registrarSalida`
    // (ahí vive el rechazo por defecto); este movimiento solo registra fiel
    // el resultado que ya fue autorizado aguas arriba.
    if (!Number.isFinite(props.cantidadResultante)) {
      throw new CantidadStockInvalidaException(props.cantidadResultante);
    }
    return new MovimientoStock({
      ...props,
      referenciaId: props.referenciaId ?? null,
      occurredOn: new Date(),
    });
  }

  static desdePersistencia(props: MovimientoStockProps, id: UniqueEntityId): MovimientoStock {
    return new MovimientoStock(props, id);
  }

  get productoId(): UniqueEntityId {
    return this.props.productoId;
  }

  get tipo(): TipoMovimiento {
    return this.props.tipo;
  }

  get cantidad(): number {
    return this.props.cantidad;
  }

  get motivo(): MotivoMovimiento {
    return this.props.motivo;
  }

  get cantidadResultante(): number {
    return this.props.cantidadResultante;
  }

  get occurredOn(): Date {
    return this.props.occurredOn;
  }

  get referenciaId(): string | null {
    return this.props.referenciaId;
  }
}
