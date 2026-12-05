import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConsultarSuscripcionDelNegocioUseCase } from '@modules/suscripciones/application/consultar-suscripcion-del-negocio.use-case';
import { CobroDelPlan, CobroDelPlanPort } from '../../application/ports/cobro-del-plan.port';

/**
 * Cumple `CobroDelPlanPort` con el módulo del cobro con tarjeta (O3): qué
 * pasarela está enchufada y en qué anda la suscripción del negocio.
 *
 * Es una lectura de la base, sin salir a la pasarela: `GET /tenants/mi-plan`
 * lo consulta todo usuario cada vez que abre la app.
 *
 * Abre el contexto del negocio pedido: la suscripción se busca por el negocio
 * del contexto, y el que pregunta acá dice de cuál quiere saber.
 */
@Injectable()
export class SuscripcionesCobroDelPlanAdapter extends CobroDelPlanPort {
  constructor(private readonly suscripcionDelNegocio: ConsultarSuscripcionDelNegocioUseCase) {
    super();
  }

  consultar(tenantId: string): Promise<CobroDelPlan> {
    return TenantContext.run(tenantId, () => this.suscripcionDelNegocio.execute());
  }
}
