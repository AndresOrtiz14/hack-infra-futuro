import { Logger } from '@nestjs/common';
import { EventPublisher } from '@shared/application/event-publisher';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { ScopeDeTenantPort } from '../ports/scope-de-tenant.port';
import { CobroDelPlanPort } from '../ports/cobro-del-plan.port';
import { DIAS_DE_GRACIA_DE_LO_PAGADO, diasDeGraciaDelNegocio } from '../../domain/vigencia-del-plan';

export interface VencerTrialsInput {
  /** Fecha de corte (por defecto ahora); permite testear y reprocesar. */
  hoy?: Date;
}

export interface VencerTrialsOutput {
  vencidos: number;
}

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/**
 * Cron diario: pasa a modo consulta a los negocios que se quedaron sin plan
 * vigente (O2-RF2). Idempotente: correrlo dos veces el mismo día no hace nada
 * la segunda.
 *
 * - En prueba, cuando `trialHasta + gracia` ya pasó (publica
 *   `tenant.trial-vencido`, que avisa en la campanita).
 * - Activo, cuando `pagadoHasta + gracia de lo pagado` ya pasó (30 días desde el
 *   02-11-2026: la prueba sigue en 3).
 * - UN ACTIVO SIN `pagadoHasta` NO VENCE NUNCA (O2-RN1, D6): don Claudio.
 *
 * LA DECISIÓN SE TOMA CON LA FILA DEL NEGOCIO TOMADA
 * (`modificarPlanConBloqueo`). La lista de candidatos se lee al principio del
 * barrido, y un pago puede entrar entre esa lectura y el momento en que le toca
 * a ese negocio. Guardando lo leído al principio, el barrido devolvía a modo
 * consulta a quien acababa de pagar.
 *
 * CADA TENANT SE PROCESA DENTRO DE SU PROPIO CONTEXTO (auditoría 24-08, P7):
 * sin eso, el aviso "se terminó tu prueba gratis" quedaba guardado en un
 * negocio fantasma. Scope por tenant y try/catch por tenant, para que un
 * negocio que falla no deje sin vencer a los demás.
 *
 * El contexto se abre a través de `ScopeDeTenantPort`, no importando
 * `TenantContext`: así la capa de aplicación sigue sin conocer el framework.
 */
export class VencerTrialsUseCase {
  private readonly logger = new Logger(VencerTrialsUseCase.name);

  constructor(
    private readonly tenants: TenantRepository,
    private readonly publisher: EventPublisher,
    private readonly scope: ScopeDeTenantPort,
    /** Días de gracia (`PLAN_DIAS_DE_GRACIA`); se leen en cada corrida. */
    private readonly diasDeGracia: () => number = () => 3,
    /**
     * Para no vencer a quien la pasarela todavía le está reintentando el cobro
     * (19-10-2026). Opcional para los tests de antes: sin él, gracia de siempre.
     */
    private readonly cobro?: CobroDelPlanPort,
    private readonly diasExtraConReintento: () => number = () => 0,
    /** Días de gracia de lo pagado (`PLAN_DIAS_DE_GRACIA_PAGADO`). */
    private readonly diasDeGraciaDeLoPagado: () => number = () => DIAS_DE_GRACIA_DE_LO_PAGADO,
  ) {}

  async execute(input: VencerTrialsInput = {}): Promise<VencerTrialsOutput> {
    const hoy = input.hoy ?? new Date();
    const gracia = {
      prueba: this.diasDeGracia(),
      loPagado: this.diasDeGraciaDeLoPagado(),
      extraConReintento: this.diasExtraConReintento(),
    };
    // Candidatos: lo que venció antes del corte. Con la gracia más corta
    // descontada acá no se toma el lock de todos los que están en prueba; a
    // cada uno se le mide después la suya.
    const corte = new Date(hoy.getTime() - Math.min(gracia.prueba, gracia.loPagado) * MS_POR_DIA);
    const candidatos = await this.tenants.buscarConVencimientoAntesDe(corte);
    let vencidos = 0;
    for (const candidato of candidatos) {
      const tenantId = candidato.id.toString();
      try {
        // Con la tarjeta rebotada y la pasarela reintentando se suman días:
        // el cobro todavía puede salir solo. EN PRUEBA TAMBIÉN (re-auditoría
        // del 19-10): el que eligió el anual tiene su primer cobro al terminar
        // el mes gratis, y "Mi plan" ya le anunciaba la gracia alargada con la
        // misma regla (`ConsultarMiPlanUseCase`). Las dos tienen que dar el
        // mismo día.
        const cobroFallido =
          this.cobro !== undefined && (await this.cobro.consultar(tenantId)).suscripcion?.estado === 'con_problemas';
        // La gracia se elige con la fila tomada: si pagó recién, ya es la de lo pagado.
        const resultado = await this.tenants.modificarPlanConBloqueo(candidato.id, (tenant) =>
          tenant.vencerSiCorresponde(hoy, diasDeGraciaDelNegocio(tenant, gracia, cobroFallido)),
        );
        if (resultado === null || !resultado.cambiado) continue;
        // El evento ya quedó en el buzón en la misma transacción, con su
        // negocio (P6). Este es el camino rápido, y va dentro del contexto del
        // negocio: es lo que deja el aviso donde el dueño lo ve (P7).
        await this.scope.ejecutarEn(tenantId, () =>
          this.publisher.publish(resultado.tenant.pullDomainEvents()),
        );
        vencidos += 1;
      } catch (error) {
        // Un negocio que falla no puede frenar el vencimiento de los demás.
        this.logger.warn(
          `No pudimos vencer el plan del tenant ${tenantId}`,
          error instanceof Error ? error.message : error,
        );
      }
    }
    return { vencidos };
  }
}
