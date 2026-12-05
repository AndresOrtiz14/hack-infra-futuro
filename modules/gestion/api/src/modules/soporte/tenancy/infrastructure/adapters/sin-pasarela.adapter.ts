import { Injectable } from '@nestjs/common';
import { CobroDelPlan, CobroDelPlanPort } from '../../application/ports/cobro-del-plan.port';

/**
 * Cumple `CobroDelPlanPort` mientras no hay pasarela: nadie paga con tarjeta,
 * así que no hay suscripción que mostrar. Los pagos se anotan desde la consola
 * de la plataforma. Lo reemplaza el adaptador del paquete del cobro (O3).
 */
@Injectable()
export class SinPasarelaAdapter extends CobroDelPlanPort {
  consultar(): Promise<CobroDelPlan> {
    return Promise.resolve({ pasarela: 'apagada', suscripcion: null });
  }
}
