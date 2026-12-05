import { Logger } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { EventPublisher } from '@shared/application/event-publisher';
import { diaChileno } from '@shared/domain/dia-chileno';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { Tenant } from '../../domain/entities/tenant.entity';
import { diasDeCalendarioEntre, DIAS_DE_AVISO_PREVIO } from '../../domain/vigencia-del-plan';
import { AvisosDelPlanPort } from '../ports/avisos-del-plan.port';
import { CobroDelPlanPort, EstadoDeSuscripcion } from '../ports/cobro-del-plan.port';
import { DIAS_DE_GRACIA_DE_LO_PAGADO, DIAS_HASTA_LA_PAUSA, diasDeGraciaDelNegocio, fechaDeLaPausa } from '../../domain/vigencia-del-plan';
import { ScopeDeTenantPort } from '../ports/scope-de-tenant.port';
import {
  DatosDelAviso,
  EtapaDelAviso,
  correoDeVencimientoDelPlan,
  mensajeDelAviso,
  tituloDelAviso,
} from './aviso-de-vencimiento';

export interface AvisarVencimientoDelPlanOutput {
  avisados: number;
}

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/**
 * AVISAR ANTES DE QUE VENZA (O2-RF8): a los 7, 3 y 1 días del fin de la
 * prueba (o de lo pagado, si no hay una suscripción que lo renueve sola) y el
 * día que vence. Una notificación a cada administrador y un correo al dueño.
 *
 * Y AL QUE PAGÓ Y NO RENUEVA, DOS MÁS (29-11-2026, #159): el día que pasa a
 * solo vender (el 15) y el día que pasa a modo consulta (el 30). Por la
 * campana y por correo, con la misma regla de una sola vez.
 *
 * CADA UMBRAL SALE UNA SOLA VEZ, y lo garantiza la fila del negocio: el umbral
 * se anota con la fila tomada, y en la misma transacción queda en el buzón el
 * evento `tenant.plan-por-vencer` que notificaciones convierte en la campanita
 * de cada administrador. Dos réplicas, o el cron y el disparo a mano, no avisan
 * dos veces. Si el correo falla después de anotar, ese correo se pierde (queda
 * en el log): repetirlo es peor que perder uno de cuatro.
 *
 * Corre en el mismo barrido que vence, después de vencer: al que ya quedó en
 * modo consulta no se le avisa "vence hoy".
 */
export class AvisarVencimientoDelPlanUseCase {
  private readonly logger = new Logger(AvisarVencimientoDelPlanUseCase.name);

  constructor(
    private readonly tenants: TenantRepository,
    private readonly cobro: CobroDelPlanPort,
    private readonly avisos: AvisosDelPlanPort,
    private readonly correo: CorreoPort,
    private readonly publisher: EventPublisher,
    private readonly scope: ScopeDeTenantPort,
    private readonly diasDeGracia: () => number,
    /** Los días que se suman mientras la pasarela reintenta (19-10-2026). */
    private readonly diasExtraConReintento: () => number = () => 0,
    /** Días de gracia de lo pagado y desde cuándo solo se vende (02-11-2026). */
    private readonly diasDeGraciaDeLoPagado: () => number = () => DIAS_DE_GRACIA_DE_LO_PAGADO,
    private readonly diasHastaLaPausa: () => number = () => DIAS_HASTA_LA_PAUSA,
  ) {}

  async execute(input: { hoy?: Date } = {}): Promise<AvisarVencimientoDelPlanOutput> {
    const hoy = input.hoy ?? new Date();
    const gracia = {
      prueba: this.diasDeGracia(),
      loPagado: this.diasDeGraciaDeLoPagado(),
      extraConReintento: this.diasExtraConReintento(),
    };
    const pausa = this.diasHastaLaPausa();
    const despues = { pausa, consulta: gracia.loPagado };
    // Un día de holgura sobre los 7: la cuenta es por días de calendario, no por horas.
    const limite = new Date(hoy.getTime() + (DIAS_DE_AVISO_PREVIO + 1) * MS_POR_DIA);
    const candidatos = await this.tenants.buscarConVencimientoAntesDe(limite, { tambienEnConsulta: true });
    let avisados = 0;

    for (const candidato of candidatos) {
      const tenantId = candidato.id.toString();
      try {
        // Lo que no toca se descarta sin tomar la fila de nadie.
        if (candidato.umbralDeAvisoPendiente(hoy, despues) === null) continue;
        // En prueba también: con la tarjeta inscrita en el plan anual, el fin de
        // la prueba es el primer cobro, y "tu prueba termina" sería falso.
        const estadoDelCobro =
          candidato.estado.esActivo() || candidato.estado.esTrial() ? await this.estadoDelCobro(tenantId) : null;
        if (estadoDelCobro === 'activa') continue;
        const destinatarios = await this.avisos.administradoresActivos(tenantId);

        // El texto se arma con la fila tomada: si alguien pagó o extendió la
        // prueba recién, lo que se avisa es lo de ahora.
        const avisado: { datos: DatosDelAviso | null } = { datos: null };
        const anotado = await this.tenants.modificarPlanConBloqueo(candidato.id, (tenant) => {
          const umbral = tenant.umbralDeAvisoPendiente(hoy, despues);
          if (umbral === null) return false;
          const cobroFallido = estadoDelCobro === 'con_problemas';
          const datos = {
            ...this.datosDelAviso(tenant, hoy, diasDeGraciaDelNegocio(tenant, gracia, cobroFallido), cobroFallido, pausa),
            etapa: etapaDelUmbral(umbral, despues),
          };
          tenant.anotarAvisoDeVencimiento(
            hoy,
            {
              referenciaId: `plan-por-vencer:${diaChileno(datos.vence)}:${umbral}`,
              titulo: tituloDelAviso(datos),
              mensaje: mensajeDelAviso(datos),
              destinatarios,
            },
            despues,
          );
          avisado.datos = datos;
          return true;
        });
        if (anotado === null || !anotado.cambiado || avisado.datos === null) continue;

        // El evento ya quedó en el buzón con el umbral; este es el camino rápido.
        await this.scope.ejecutarEn(tenantId, () => this.publisher.publish(anotado.tenant.pullDomainEvents()));
        await this.correoAlDueno(tenantId, avisado.datos);
        avisados += 1;
      } catch (error) {
        this.logger.warn(
          `No pudimos avisar el vencimiento del plan del negocio ${tenantId}`,
          error instanceof Error ? error.message : error,
        );
      }
    }
    return { avisados };
  }

  /**
   * Con una suscripción activa el cargo lo hace la pasarela: no hay que avisar.
   * Con el cobro rebotado y la pasarela reintentando, la gracia es más larga y
   * el aviso lo dice.
   */
  private async estadoDelCobro(tenantId: string): Promise<EstadoDeSuscripcion | null> {
    const { suscripcion } = await this.cobro.consultar(tenantId);
    return suscripcion?.estado ?? null;
  }

  private datosDelAviso(tenant: Tenant, hoy: Date, gracia: number, reintentando: boolean, pausa: number): DatosDelAviso {
    const esPrueba = tenant.estado.esTrial();
    const vence = (esPrueba ? tenant.trialHasta : tenant.pagadoHasta) as Date;
    return {
      nombreNegocio: tenant.nombre,
      subdominio: tenant.subdominio.valor,
      esPrueba,
      diasRestantes: diasDeCalendarioEntre(hoy, vence),
      vence,
      graciaHasta: new Date(vence.getTime() + gracia * MS_POR_DIA),
      pausaDesde: fechaDeLaPausa(tenant, pausa),
      reintentando,
    };
  }

  /** Que falle el correo no deshace el aviso de la campanita, que ya salió. */
  private async correoAlDueno(tenantId: string, datos: DatosDelAviso): Promise<void> {
    try {
      const para = await this.avisos.correoDelDueno(tenantId);
      if (para === null) {
        this.logger.warn(`El negocio ${tenantId} no tiene correo del dueño: el aviso de vencimiento salió solo en la app`);
        return;
      }
      await this.correo.enviar(correoDeVencimientoDelPlan(para, datos));
    } catch (error) {
      this.logger.error(
        `No pudimos mandar el correo de vencimiento del plan al negocio ${tenantId}`,
        error instanceof Error ? error.message : error,
      );
    }
  }
}

/** Si el umbral es uno de los de después de vencer lo pagado: el día 15 o el día 30. */
function etapaDelUmbral(umbral: number, despues: { pausa: number; consulta: number }): EtapaDelAviso | undefined {
  if (umbral === -despues.consulta) return 'modo_consulta';
  if (umbral === -despues.pausa) return 'solo_vender';
  return undefined;
}
