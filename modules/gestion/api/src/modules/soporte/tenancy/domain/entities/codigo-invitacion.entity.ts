import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CodigoInvitacionCanjeado } from '../events/codigo-invitacion-canjeado.event';
import { CodigoInvitacionInvalidoException, UsosMaximosInvalidosException, CodigoInvitacionInactivoException, CodigoInvitacionVencidoException, CodigoInvitacionAgotadoException } from '../../tenancy.exceptions';

export interface CodigoInvitacionProps {
  codigo: string;
  usosMaximos: number;
  usos: number;
  venceEl: Date | null;
  activo: boolean;
}

export interface CrearCodigoInvitacionArgs {
  codigo: string;
  usosMaximos: number;
  /** null = no vence por fecha (solo por usos o desactivación). */
  venceEl?: Date | null;
}

/**
 * Código de invitación: llave de registro para la cohorte Biobío (Fase 3,
 * registro con llave). Se canjea al crear un tenant; controla vigencia por
 * fecha, cupo de usos y desactivación manual.
 */
export class CodigoInvitacion extends AggregateRoot<CodigoInvitacionProps> {
  private static readonly FORMATO = /^[A-Z0-9-]{4,40}$/;

  private constructor(props: CodigoInvitacionProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** RN-16: código normalizado a mayúsculas; usos máximos entero >= 1. */
  static crear(args: CrearCodigoInvitacionArgs): CodigoInvitacion {
    const codigo = (args.codigo ?? '').trim().toUpperCase();
    if (!CodigoInvitacion.FORMATO.test(codigo)) {
      throw new CodigoInvitacionInvalidoException(args.codigo);
    }
    if (!Number.isInteger(args.usosMaximos) || args.usosMaximos < 1) {
      throw new UsosMaximosInvalidosException(args.usosMaximos);
    }
    return new CodigoInvitacion({
      codigo,
      usosMaximos: args.usosMaximos,
      usos: 0,
      venceEl: args.venceEl ?? null,
      activo: true,
    });
  }

  static desdePersistencia(props: CodigoInvitacionProps, id: UniqueEntityId): CodigoInvitacion {
    return new CodigoInvitacion(props, id);
  }

  /**
   * RN-17: canjear exige código activo, vigente (`venceEl` inclusive: el día
   * del vencimiento todavía vale) y con usos disponibles. Consume un uso y
   * registra `codigo-invitacion.canjeado`. `hoy` viene por parámetro.
   */
  canjear(hoy: Date): void {
    if (!this.props.activo) {
      throw new CodigoInvitacionInactivoException(this.props.codigo);
    }
    if (this.props.venceEl !== null && hoy.getTime() > this.props.venceEl.getTime()) {
      throw new CodigoInvitacionVencidoException(this.props.codigo, this.props.venceEl);
    }
    if (this.props.usos >= this.props.usosMaximos) {
      throw new CodigoInvitacionAgotadoException(this.props.codigo, this.props.usosMaximos);
    }
    this.props.usos += 1;
    this.record(
      new CodigoInvitacionCanjeado(this.id.toString(), this.props.codigo, this.usosRestantes),
    );
  }

  /** Desactivación manual (idempotente). */
  desactivar(): void {
    this.props.activo = false;
  }

  // ── Getters ──────────────────────────────────────────────────────────────

  get codigo(): string {
    return this.props.codigo;
  }

  get usosMaximos(): number {
    return this.props.usosMaximos;
  }

  get usos(): number {
    return this.props.usos;
  }

  get usosRestantes(): number {
    return this.props.usosMaximos - this.props.usos;
  }

  get venceEl(): Date | null {
    return this.props.venceEl;
  }

  get activo(): boolean {
    return this.props.activo;
  }
}
