import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { DomainEvent } from '@shared/domain/domain-event';
import { diaChileno } from '@shared/domain/dia-chileno';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { DatosDeCobroAnual, correoDeCobroAnual, textoDelAvisoDeCobroAnual } from '../../application/aviso-de-cobro-anual';

interface CobroAnualPorVenirEvent extends DomainEvent {
  negocioId: string;
  plan: string;
  monto: number;
  cobraEl: Date | string;
  ultimos4: string | null;
  esElPrimero: boolean;
}

/**
 * Escucha `suscripcion.cobro_anual_por_venir` (11-10-2026): siete días antes
 * de cobrar el año, un aviso en la campana de cada administrador y un correo al
 * dueño, igual que el de la tarjeta rechazada. Un cobro de un año entero no
 * puede llegar de sorpresa.
 *
 * UN AVISO POR COBRO. La suscripción registra el evento una sola vez por fecha
 * de cobro, y acá la referencia (la suscripción y el día) hace que la misma
 * entrega por dos caminos deje una sola notificación. El correo sale SOLO si la
 * notificación se creó en esta entrega.
 */
@Injectable()
export class OnCobroAnualPorVenirHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCobroAnualPorVenirHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly dueno: DuenoDelNegocioPort,
    private readonly correo: CorreoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('suscripcion.cobro_anual_por_venir', (evento) =>
      this.manejar(evento as CobroAnualPorVenirEvent),
    );
  }

  /** El negocio sale del evento: lo descubre la sincronización diaria, que revisa todos los negocios. */
  manejar(evento: CobroAnualPorVenirEvent): Promise<void> {
    return TenantContext.run(evento.negocioId, () => this.avisar(evento));
  }

  private async avisar(evento: CobroAnualPorVenirEvent): Promise<void> {
    const datos: DatosDeCobroAnual = {
      plan: evento.plan,
      monto: evento.monto,
      cobraEl: new Date(evento.cobraEl),
      ultimos4: evento.ultimos4,
      esElPrimero: evento.esElPrimero,
    };
    const { titulo, mensaje } = textoDelAvisoDeCobroAnual(datos);
    const referencia = `cobro-anual:${evento.aggregateId}:${diaChileno(datos.cobraEl)}`;
    const administradores = await this.dueno.administradoresActivos();
    const destinatarios: Array<string | null> = administradores.length > 0 ? administradores : [null];
    let alguna = false;
    for (const destinatarioId of destinatarios) {
      const { creada } = await this.crear.execute({
        tenantId: evento.negocioId,
        tipo: 'cobro_anual_por_venir',
        titulo,
        mensaje,
        destinatarioId,
        referenciaId: destinatarioId === null ? referencia : `${referencia}:${destinatarioId}`,
      });
      alguna = alguna || creada;
    }
    if (!alguna) {
      return;
    }
    try {
      const dueno = await this.dueno.buscar();
      if (dueno === null) {
        this.logger.warn(
          `El negocio ${evento.negocioId} no tiene correo: el aviso del cobro anual quedó solo en la campana.`,
        );
        return;
      }
      await this.correo.enviar(correoDeCobroAnual(dueno, datos));
    } catch (error) {
      this.logger.error(
        `No se pudo mandar el correo del cobro anual del negocio ${evento.negocioId}: ${
          error instanceof Error ? error.message : 'error desconocido'
        }`,
      );
    }
  }
}
