import { AggregateRoot } from '@shared/domain/aggregate-root';
import { diaChileno } from '@shared/domain/dia-chileno';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EstadoGasto } from '../value-objects/estado-gasto.vo';
import { MedioPago } from '../value-objects/medio-pago.vo';
import { GastoRegistrado } from '../events/gasto-registrado.event';
import { GastoAnulado } from '../events/gasto-anulado.event';
import {
  DescripcionGastoVaciaException,
  MontoGastoInvalidoException,
  GastoYaAnuladoException,
  IvaDelGastoInvalidoException,
} from '../../compras.exceptions';

export interface GastoProps {
  /** Referencia por id al agregado CategoriaGasto. */
  categoriaId: UniqueEntityId;
  descripcion: string;
  /** SIEMPRE Money > 0 (RN-13); el gasto ya incluye su IVA si lo tuviera. */
  monto: Money;
  /** Fecha del gasto; SIEMPRE viene por parámetro (reloj nunca implícito). */
  fecha: Date;
  /** Cuenta de tesorería de la que salió la plata (otro módulo, por id). */
  cuentaId: UniqueEntityId;
  /** VO LOCAL: duplicación consciente con tesoreria (ver spec.md, RN-20). */
  medioPago: MedioPago;
  estado: EstadoGasto;
  /**
   * El local del gasto, o `null` si es General del negocio (el contador, la
   * patente: no son de ningún local y no se reparten). Lo decide
   * `localDelGasto` al registrarlo y no cambia.
   */
  sucursalId: string | null;
  /**
   * Quién lo anotó. `null` en los de antes de guardarlo y en los que anota el
   * sistema solo. El de hoy lo anula esa persona; cualquier otra, con la clave
   * de un administrador.
   */
  registradoPor?: string | null;
  /**
   * EL IVA DE LA FACTURA DEL GASTO (24-10-2026). `null` (y ausente en los de
   * antes) = sin factura: el gasto se resta entero, como siempre. Con factura,
   * "Lo que quedó" resta el neto (monto menos este IVA), igual que las ventas
   * se cuentan sin IVA: ese IVA se recupera como crédito fiscal.
   */
  ivaDeLaFactura?: Money | null;
}

/**
 * Egreso simple ya pagado (sueldos, arriendo, servicios). Nace registrado —
 * la plata ya salió de la cuenta — y solo admite anular. Simplificación
 * deliberada de la referencia Django: sin estado 'pendiente' (lo pendiente
 * de pago se modela con FacturaCompra) y con la categoría directa en el
 * gasto, no heredada del proveedor.
 */
export class Gasto extends AggregateRoot<GastoProps> {
  private constructor(props: GastoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /**
   * `id` opcional (P5): un caller con clave de idempotencia (la comisión de
   * Transbank) pasa un id DERIVADO de esa clave, para que el reintento sea el
   * mismo gasto y no uno nuevo. Sin id, se sortea como siempre.
   */
  static crear(
    props: {
      categoriaId: UniqueEntityId;
      descripcion: string;
      monto: Money;
      fecha: Date;
      cuentaId: UniqueEntityId;
      medioPago: MedioPago;
      /** `null` = General del negocio. Ver `localDelGasto`. */
      sucursalId: string | null;
      registradoPor?: string | null;
      /** Si trae factura, su IVA (incluido en `monto`). Sin esto, sin factura. */
      ivaDeLaFactura?: Money | null;
    },
    id?: UniqueEntityId,
  ): Gasto {
    const descripcion = props.descripcion.trim();
    if (descripcion === '') {
      throw new DescripcionGastoVaciaException();
    }
    if (props.monto.esCero() || props.monto.esNegativo()) {
      throw new MontoGastoInvalidoException(props.monto);
    }
    const iva = props.ivaDeLaFactura ?? null;
    if (iva !== null && (iva.esNegativo() || iva.pesos >= props.monto.pesos)) {
      throw new IvaDelGastoInvalidoException();
    }
    const gasto = new Gasto(
      {
        categoriaId: props.categoriaId,
        descripcion,
        monto: props.monto,
        fecha: props.fecha,
        cuentaId: props.cuentaId,
        medioPago: props.medioPago,
        estado: EstadoGasto.REGISTRADO,
        sucursalId: props.sucursalId,
        registradoPor: props.registradoPor ?? null,
        ivaDeLaFactura: iva,
      },
      id,
    );
    gasto.record(
      new GastoRegistrado(
        gasto.id.toString(),
        props.categoriaId.toString(),
        props.cuentaId.toString(),
        props.medioPago.codigo,
        props.monto,
        props.sucursalId,
        diaDe(props.fecha),
      ),
    );
    return gasto;
  }

  static desdePersistencia(props: GastoProps, id: UniqueEntityId): Gasto {
    return new Gasto(props, id);
  }

  get categoriaId(): UniqueEntityId {
    return this.props.categoriaId;
  }

  get descripcion(): string {
    return this.props.descripcion;
  }

  get monto(): Money {
    return this.props.monto;
  }

  get fecha(): Date {
    return this.props.fecha;
  }

  get cuentaId(): UniqueEntityId {
    return this.props.cuentaId;
  }

  get medioPago(): MedioPago {
    return this.props.medioPago;
  }

  get estado(): EstadoGasto {
    return this.props.estado;
  }

  get sucursalId(): string | null {
    return this.props.sucursalId;
  }

  get registradoPor(): string | null {
    return this.props.registradoPor ?? null;
  }

  /** El IVA de la factura del gasto, o `null` si no trae factura. */
  get ivaDeLaFactura(): Money | null {
    return this.props.ivaDeLaFactura ?? null;
  }

  /** Si el gasto trae factura (con su IVA anotado). */
  get conFactura(): boolean {
    return this.ivaDeLaFactura !== null;
  }

  /**
   * RN-15: anula el gasto y registra `gasto.anulado` para que tesoreria
   * reponga el monto en la cuenta. Anular dos veces es un error.
   */
  anular(): void {
    if (this.props.estado.esAnulado()) {
      throw new GastoYaAnuladoException(this.id.toString());
    }
    this.props.estado = EstadoGasto.ANULADO;
    this.record(
      new GastoAnulado(
        this.id.toString(),
        this.props.cuentaId.toString(),
        this.props.monto,
        this.props.medioPago.codigo,
        this.props.sucursalId,
        diaDe(this.props.fecha),
      ),
    );
  }

  /** El día del gasto en el calendario de Chile. Ver `diaDe`. */
  get dia(): string {
    return diaDe(this.props.fecha);
  }
}

/**
 * El día de un gasto, 'AAAA-MM-DD'. La columna es `date` y al leerla llega como
 * texto ('2026-10-15'): convertirla a `Date` la pondría a medianoche UTC, que en
 * Chile es el día anterior. Recién registrada es un `Date` al mediodía local.
 */
export function diaDe(fecha: Date | string): string {
  if (typeof fecha === 'string') return fecha.slice(0, 10);
  return diaChileno(fecha);
}
