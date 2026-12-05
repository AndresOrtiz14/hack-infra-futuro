import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Plan } from '../value-objects/plan.vo';
import { PagoDelPlanInvalidoException } from '../../tenancy.exceptions';

/**
 * Quién cobró. La pasarela (`flow`, o `simulada` en desarrollo) o, cuando la
 * plataforma lo anota a mano, el medio con que le pagaron.
 */
export const PROVEEDORES_DE_PAGO = ['flow', 'simulada', 'transferencia', 'efectivo', 'otro'] as const;
export type ProveedorDePago = (typeof PROVEEDORES_DE_PAGO)[number];

/** Qué se pagó: el plan, o los adicionales (que no mueven nada del plan). */
export type ConceptoDelPago = 'plan' | 'adicionales';

/** Por ahora solo se anotan pagos aprobados; el estado queda para anularlos algún día. */
export type EstadoPagoDelPlan = 'aprobado';

export interface PagoDelPlanProps {
  tenantId: UniqueEntityId;
  proveedor: ProveedorDePago;
  /** El id del pago en el proveedor. Único por proveedor: es la llave de idempotencia. */
  referenciaExterna: string;
  plan: Plan;
  monto: Money;
  periodoDesde: Date;
  periodoHasta: Date;
  estado: EstadoPagoDelPlan;
  /** Usuario de plataforma que lo anotó; `null` si llegó de la pasarela. */
  registradoPor: string | null;
  nota: string | null;
  pagadoEl: Date;
  /** Sin decirlo, el plan: así es todo lo anotado antes de los adicionales. */
  concepto?: ConceptoDelPago;
}

const LARGO_MAXIMO_REFERENCIA = 200;
const LARGO_MAXIMO_NOTA = 500;

/**
 * UN PAGO DEL PLAN: qué negocio pagó, cuánto, por qué período y quién lo
 * registró (O3-RF11, O4-RN2).
 *
 * Es inmutable: un pago anotado no se edita. Si estuvo mal, el camino es
 * anularlo (todavía no existe), no reescribir la historia de lo cobrado.
 */
export class PagoDelPlan extends AggregateRoot<PagoDelPlanProps> {
  private constructor(props: PagoDelPlanProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(props: Omit<PagoDelPlanProps, 'estado'>): PagoDelPlan {
    if (!(PROVEEDORES_DE_PAGO as readonly string[]).includes(props.proveedor)) {
      throw new PagoDelPlanInvalidoException(`el proveedor "${String(props.proveedor)}" no existe`);
    }
    const referenciaExterna = (props.referenciaExterna ?? '').trim();
    if (referenciaExterna === '' || referenciaExterna.length > LARGO_MAXIMO_REFERENCIA) {
      throw new PagoDelPlanInvalidoException('la referencia del pago tiene que venir y no pasar de 200 letras');
    }
    if (props.monto.esNegativo()) {
      throw new PagoDelPlanInvalidoException('el monto no puede ser negativo');
    }
    if (props.periodoHasta.getTime() <= props.periodoDesde.getTime()) {
      throw new PagoDelPlanInvalidoException('el período pagado tiene que terminar después de empezar');
    }
    const nota = props.nota?.trim() || null;
    if (nota !== null && nota.length > LARGO_MAXIMO_NOTA) {
      throw new PagoDelPlanInvalidoException('la nota no puede pasar de 500 letras');
    }
    return new PagoDelPlan({ ...props, referenciaExterna, nota, estado: 'aprobado' });
  }

  static desdePersistencia(props: PagoDelPlanProps, id: UniqueEntityId): PagoDelPlan {
    return new PagoDelPlan(props, id);
  }

  get tenantId(): UniqueEntityId {
    return this.props.tenantId;
  }

  get proveedor(): ProveedorDePago {
    return this.props.proveedor;
  }

  get referenciaExterna(): string {
    return this.props.referenciaExterna;
  }

  get plan(): Plan {
    return this.props.plan;
  }

  get monto(): Money {
    return this.props.monto;
  }

  get periodoDesde(): Date {
    return this.props.periodoDesde;
  }

  get periodoHasta(): Date {
    return this.props.periodoHasta;
  }

  get estado(): EstadoPagoDelPlan {
    return this.props.estado;
  }

  get registradoPor(): string | null {
    return this.props.registradoPor;
  }

  get nota(): string | null {
    return this.props.nota;
  }

  get pagadoEl(): Date {
    return this.props.pagadoEl;
  }

  get concepto(): ConceptoDelPago {
    return this.props.concepto ?? 'plan';
  }
}

/**
 * Suma meses de calendario sin desbordar: el 31 de enero más un mes es el 28
 * (o 29) de febrero, no el 3 de marzo. Va en UTC porque `pagadoHasta` es un
 * instante, y la hora del día se conserva.
 */
export function sumarMeses(desde: Date, meses: number): Date {
  const resultado = new Date(desde.getTime());
  const dia = resultado.getUTCDate();
  resultado.setUTCDate(1);
  resultado.setUTCMonth(resultado.getUTCMonth() + meses);
  const ultimoDelMes = new Date(
    Date.UTC(resultado.getUTCFullYear(), resultado.getUTCMonth() + 1, 0),
  ).getUTCDate();
  resultado.setUTCDate(Math.min(dia, ultimoDelMes));
  return resultado;
}
