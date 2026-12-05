import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoStock } from './movimiento-stock.entity';
import { TipoMovimiento } from '../value-objects/tipo-movimiento.vo';
import { MotivoMovimiento } from '../value-objects/motivo-movimiento.vo';
import { StockAjustado } from '../events/stock-ajustado.event';
import { StockBajoDetectado } from '../events/stock-bajo-detectado.event';
import { CantidadMovimientoInvalidaException } from '../../inventario.exceptions';
import { CantidadStockInvalidaException } from '../../inventario.exceptions';
import { StockInsuficienteException } from '../../inventario.exceptions';
import { AjusteSinCambioException } from '../../inventario.exceptions';
import { StockMinimoInvalidoException } from '../../inventario.exceptions';
import { redondear } from '../conteo-de-inventario';

interface StockProductoProps {
  /** Producto al que pertenece este stock (referencia por id al módulo catálogo). */
  productoId: UniqueEntityId;
  /**
   * Cantidad actual. Puede ser decimal (kg). Por defecto no puede quedar
   * negativa, PERO ver RN-02 en spec.md: la salida por venta puede pedir
   * `permitirNegativo` y sí dejarla bajo cero (una boleta no puede fallar
   * porque el kardex esté desactualizado respecto de la bodega física).
   */
  cantidad: number;
  /** Umbral de alerta. 0 = alerta desactivada (criterio de la referencia Django). */
  stockMinimo: number;
}

/**
 * Agregado raíz del inventario: el stock en tiempo real de UN producto.
 *
 * Filosofía heredada del proyecto hermano (commit 742d0e2): TODO cambio de
 * cantidad pasa por un método que registra un MovimientoStock — nunca se toca
 * la cantidad sin dejar rastro de por qué. Los movimientos generados en la
 * sesión quedan en `movimientos` para que la capa de aplicación los persista;
 * el historial completo vive en MovimientoStockRepository.
 */
export class StockProducto extends AggregateRoot<StockProductoProps> {
  private _movimientos: MovimientoStock[] = [];

  private constructor(props: StockProductoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(props: {
    productoId: UniqueEntityId;
    cantidadInicial?: number;
    stockMinimo?: number;
  }): StockProducto {
    const cantidadInicial = props.cantidadInicial ?? 0;
    const stockMinimo = props.stockMinimo ?? 0;

    if (!Number.isFinite(stockMinimo) || stockMinimo < 0) {
      throw new StockMinimoInvalidoException(stockMinimo);
    }
    if (!Number.isFinite(cantidadInicial) || cantidadInicial < 0) {
      throw new CantidadStockInvalidaException(cantidadInicial);
    }

    const stock = new StockProducto({
      productoId: props.productoId,
      cantidad: 0,
      stockMinimo,
    });
    if (cantidadInicial > 0) {
      // El stock inicial también es un movimiento: sin él, la cantidad
      // aparecería "de la nada" y se rompería la trazabilidad (RN-01).
      stock.registrarEntrada(cantidadInicial, MotivoMovimiento.INICIAL);
    }
    return stock;
  }

  static desdePersistencia(props: StockProductoProps, id: UniqueEntityId): StockProducto {
    return new StockProducto(props, id);
  }

  get productoId(): UniqueEntityId {
    return this.props.productoId;
  }

  get cantidad(): number {
    return this.props.cantidad;
  }

  get stockMinimo(): number {
    return this.props.stockMinimo;
  }

  /** Movimientos generados en esta sesión (pendientes de persistir). */
  get movimientos(): ReadonlyArray<MovimientoStock> {
    return this._movimientos;
  }

  /** Bajo mínimo = cantidad ≤ mínimo, con mínimo > 0 (0 desactiva la alerta). */
  estaBajoMinimo(): boolean {
    return this.props.stockMinimo > 0 && this.props.cantidad <= this.props.stockMinimo;
  }

  registrarEntrada(
    cantidad: number,
    motivo: MotivoMovimiento,
    referenciaId?: string | null,
  ): MovimientoStock {
    this.validarDelta(cantidad);
    return this.aplicarMovimiento(
      TipoMovimiento.ENTRADA,
      cantidad,
      motivo,
      this.props.cantidad + cantidad,
      referenciaId,
    );
  }

  /**
   * @param permitirNegativo RN-02 (spec.md): por decisión de negocio el
   *   stock PUEDE quedar negativo cuando las ventas operan más rápido que
   *   los ingresos de compra. El handler de `comprobante.emitido` (venta) lo
   *   pasa en `true` — una boleta ya emitida no puede fallar ni saltearse el
   *   descuento porque el kardex esté atrasado respecto de la bodega física;
   *   el negativo queda como señal de que hay que reponer/regularizar. La
   *   salida manual (HTTP) y el handler de remitos NO lo piden: el spec solo
   *   exceptúa a la venta, así que ahí se mantiene el rechazo estricto de
   *   siempre.
   */
  registrarSalida(
    cantidad: number,
    motivo: MotivoMovimiento,
    referenciaId?: string | null,
    permitirNegativo = false,
  ): MovimientoStock {
    this.validarDelta(cantidad);
    const cantidadNueva = this.props.cantidad - cantidad;
    if (cantidadNueva < 0 && !permitirNegativo) {
      throw new StockInsuficienteException(
        this.props.productoId.toString(),
        this.props.cantidad,
        cantidad,
      );
    }
    return this.aplicarMovimiento(TipoMovimiento.SALIDA, cantidad, motivo, cantidadNueva, referenciaId);
  }

  /** Fija el stock contado; el movimiento registra la DIFERENCIA con lo anterior. */
  ajustar(cantidadNueva: number, motivo: MotivoMovimiento, referenciaId?: string | null): MovimientoStock {
    if (!Number.isFinite(cantidadNueva) || cantidadNueva < 0) {
      throw new CantidadStockInvalidaException(cantidadNueva);
    }
    const delta = cantidadNueva - this.props.cantidad;
    if (delta === 0) {
      throw new AjusteSinCambioException(cantidadNueva);
    }
    return this.aplicarMovimiento(TipoMovimiento.AJUSTE, Math.abs(delta), motivo, cantidadNueva, referenciaId);
  }

  /**
   * LA TOMA DE INVENTARIO: aplica la DIFERENCIA entre lo contado y lo que el
   * sistema tenía cuando se contó, sobre el saldo de AHORA (ver
   * `conteo-de-inventario.ts`). Así lo vendido entre contar y guardar se
   * respeta, en vez de borrarse como hacía el reconteo que fija el número.
   *
   * Devuelve `null` cuando lo contado coincide: no hay nada que corregir y NO es
   * un error (en un conteo de 300 productos, la mayoría coincide).
   *
   * El saldo puede quedar negativo (RN-02): si contaste 2, el sistema tenía 5 y
   * después se vendieron 4, el kardex dice que se vendió más de lo que había.
   * Ese negativo es la señal honesta de que algo no calza, no un número a
   * esconder.
   */
  corregirPorConteo(
    contado: number,
    saldoAlMomento: number,
    referenciaId?: string | null,
  ): MovimientoStock | null {
    if (!Number.isFinite(contado) || contado < 0) {
      throw new CantidadStockInvalidaException(contado);
    }
    const diferencia = redondear(contado - saldoAlMomento);
    if (diferencia === 0) return null;
    return this.aplicarMovimiento(
      TipoMovimiento.AJUSTE,
      Math.abs(diferencia),
      MotivoMovimiento.CONTEO,
      redondear(this.props.cantidad + diferencia),
      referenciaId,
    );
  }

  /**
   * Cambia el umbral de alerta de una ficha ya abierta (decimales permitidos:
   * productos a granel). Subir o bajar el mínimo puede cruzar el umbral SIN
   * que la cantidad se mueva (ej. subirlo por sobre el stock actual), así que
   * se reevalúa igual que en `aplicarMovimiento`: solo se emite
   * `StockBajoDetectado` si el ANTES no estaba bajo mínimo y el DESPUÉS sí
   * (mismo criterio "solo en el cruce" que ya usa el ledger).
   */
  actualizarStockMinimo(nuevoMinimo: number): void {
    if (!Number.isFinite(nuevoMinimo) || nuevoMinimo < 0) {
      throw new StockMinimoInvalidoException(nuevoMinimo);
    }
    const estabaBajoMinimo = this.estaBajoMinimo();
    this.props.stockMinimo = nuevoMinimo;
    if (!estabaBajoMinimo && this.estaBajoMinimo()) {
      this.record(
        new StockBajoDetectado(
          this.id.toString(),
          this.props.productoId.toString(),
          this.props.cantidad,
          this.props.stockMinimo,
        ),
      );
    }
  }

  /**
   * PONERLE NOMBRE AL PRODUCTO EN LOS AVISOS DE STOCK BAJO que este cambio dejó
   * pendientes. El stock solo conoce el id del producto; el nombre lo trae el
   * repositorio después de mover el stock y solo si hubo aviso, para no
   * consultar el catálogo en cada venta. Sin nombre no se toca nada.
   */
  nombrarProductoEnLosAvisos(nombre: string | null | undefined): void {
    const limpio = (nombre ?? '').trim();
    if (limpio === '') return;
    for (const evento of this.domainEvents) {
      if (evento instanceof StockBajoDetectado) evento.nombreProducto = limpio;
    }
  }

  /** El local de los avisos de stock bajo que este cambio dejó pendientes. */
  ponerElLocalEnLosAvisos(sucursalId: string): void {
    for (const evento of this.domainEvents) {
      if (evento instanceof StockBajoDetectado) evento.sucursalId = sucursalId;
    }
  }

  /** Si este cambio dejó algún aviso de stock bajo por publicar. */
  tieneAvisoDeStockBajo(): boolean {
    return this.domainEvents.some((evento) => evento instanceof StockBajoDetectado);
  }

  private validarDelta(cantidad: number): void {
    if (!Number.isFinite(cantidad) || cantidad <= 0) {
      throw new CantidadMovimientoInvalidaException(cantidad);
    }
  }

  private aplicarMovimiento(
    tipo: TipoMovimiento,
    magnitud: number,
    motivo: MotivoMovimiento,
    cantidadNueva: number,
    referenciaId?: string | null,
  ): MovimientoStock {
    const estabaBajoMinimo = this.estaBajoMinimo();
    const delta = cantidadNueva - this.props.cantidad;
    this.props.cantidad = cantidadNueva;

    const movimiento = MovimientoStock.crear({
      productoId: this.props.productoId,
      tipo,
      cantidad: magnitud,
      motivo,
      cantidadResultante: cantidadNueva,
      referenciaId,
    });
    this._movimientos.push(movimiento);

    this.record(
      new StockAjustado(
        this.id.toString(),
        this.props.productoId.toString(),
        delta,
        tipo.codigo,
        motivo.codigo,
        cantidadNueva,
        referenciaId ?? null,
      ),
    );
    // Alerta solo al CRUZAR el mínimo hacia abajo: si ya estaba bajo mínimo,
    // no se repite; volver a superarlo re-arma la alerta para el próximo cruce.
    if (!estabaBajoMinimo && this.estaBajoMinimo()) {
      this.record(
        new StockBajoDetectado(
          this.id.toString(),
          this.props.productoId.toString(),
          cantidadNueva,
          this.props.stockMinimo,
        ),
      );
    }
    return movimiento;
  }
}
