import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import {
  DatosDeCobroRechazado,
  correoDeCobroRechazado,
  textoDelAvisoDeCobroRechazado,
} from '../../application/aviso-de-cobro-rechazado';

interface CobroRechazadoEvent extends DomainEvent {
  negocioId: string;
  plan: string;
  /** El cobro rechazado en la pasarela. `null` si no lo detalla. */
  referenciaDelCobro: string | null;
  monto: number | null;
  ultimos4: string | null;
  cubiertoHasta: Date | string | null;
  periodicidad?: 'mensual' | 'anual';
  concepto?: 'plan' | 'adicionales';
}

/**
 * Escucha `suscripcion.cobro_rechazado` (O3-CA3): un aviso en la campana de
 * cada administrador y un correo al dueño, porque el que no entra a la app en
 * toda la semana igual tiene que enterarse antes de quedarse sin vender.
 *
 * A CADA ADMINISTRADOR Y NO A TODO EL NEGOCIO, igual que
 * `tenant.plan-por-vencer`: la tarjeta del plan es de quien puede pagar, y el
 * cajero no tiene qué hacer con que el cobro del dueño rebotó. Si el negocio no
 * tiene administradores activos, va para todo el negocio antes que perderse.
 *
 * UN AVISO POR RECHAZO. Lo garantizan dos cosas: la suscripción registra el
 * evento solo cuando ENTRA en `con_problemas` (la sincronización diaria vuelve
 * a leer el mismo rechazo y no dispara nada), y acá la referencia del cobro
 * hace que la misma entrega por dos caminos deje una sola notificación. El
 * correo sale SOLO si la notificación se creó en esta entrega, y si falla queda
 * en el log: repetirlo es peor que perder uno.
 */
@Injectable()
export class OnCobroDelPlanRechazadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCobroDelPlanRechazadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly dueno: DuenoDelNegocioPort,
    private readonly correo: CorreoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('suscripcion.cobro_rechazado', (evento) => this.manejar(evento as CobroRechazadoEvent));
  }

  /**
   * El negocio sale del evento y no del contexto: el rechazo lo descubre la
   * sincronización diaria, que revisa negocios ajenos al de la sesión.
   */
  manejar(evento: CobroRechazadoEvent): Promise<void> {
    return TenantContext.run(evento.negocioId, () => this.avisar(evento));
  }

  private async avisar(evento: CobroRechazadoEvent): Promise<void> {
    const datos: DatosDeCobroRechazado = {
      plan: evento.plan,
      monto: evento.monto,
      ultimos4: evento.ultimos4,
      cubiertoHasta: evento.cubiertoHasta === null ? null : new Date(evento.cubiertoHasta),
      periodicidad: evento.periodicidad ?? 'mensual',
      concepto: evento.concepto ?? 'plan',
    };
    const { titulo, mensaje } = textoDelAvisoDeCobroRechazado(datos);
    const referencia = `cobro-rechazado:${evento.referenciaDelCobro ?? evento.aggregateId}`;
    const administradores = await this.dueno.administradoresActivos();
    const destinatarios: Array<string | null> = administradores.length > 0 ? administradores : [null];
    let alguna = false;
    for (const destinatarioId of destinatarios) {
      const { creada } = await this.crear.execute({
        tenantId: evento.negocioId,
        tipo: 'cobro_rechazado',
        titulo,
        mensaje,
        destinatarioId,
        referenciaId: destinatarioId === null ? referencia : `${referencia}:${destinatarioId}`,
      });
      alguna = alguna || creada;
    }
    // El correo sale solo si algún aviso se creó en esta entrega: la misma
    // entrega por dos caminos no lo repite.
    if (!alguna) {
      return;
    }
    try {
      const dueno = await this.dueno.buscar();
      if (dueno === null) {
        this.logger.warn(
          `El negocio ${evento.negocioId} no tiene correo: el aviso de tarjeta rechazada quedó solo en la campana.`,
        );
        return;
      }
      await this.correo.enviar(correoDeCobroRechazado(dueno, datos));
    } catch (error) {
      this.logger.error(
        `No se pudo mandar el correo de tarjeta rechazada del negocio ${evento.negocioId}: ${
          error instanceof Error ? error.message : 'error desconocido'
        }`,
      );
    }
  }
}
