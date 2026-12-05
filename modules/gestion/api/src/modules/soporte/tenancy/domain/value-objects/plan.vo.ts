import { ValueObject } from '@shared/domain/value-object';
import { PlanInvalidoException } from '../../tenancy.exceptions';

export type CodigoPlan = 'inicio' | 'pyme' | 'pro';

const CODIGOS_PLAN: readonly CodigoPlan[] = ['inicio', 'pyme', 'pro'];

interface PlanProps {
  codigo: CodigoPlan;
}

/**
 * Plan comercial del tenant. Los precios y límites por plan NO viven acá
 * (son política de la capa de aplicación / billing futuro); el dominio solo
 * distingue el nivel contratado.
 */
export class Plan extends ValueObject<PlanProps> {
  static readonly INICIO = new Plan({ codigo: 'inicio' });
  static readonly PYME = new Plan({ codigo: 'pyme' });
  static readonly PRO = new Plan({ codigo: 'pro' });

  private constructor(props: PlanProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): Plan {
    if (!CODIGOS_PLAN.includes(codigo as CodigoPlan)) {
      throw new PlanInvalidoException(codigo);
    }
    return new Plan({ codigo: codigo as CodigoPlan });
  }

  get codigo(): CodigoPlan {
    return this.props.codigo;
  }

  override toString(): string {
    return this.props.codigo;
  }
}
