import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { EnviarDteAlReceptorUseCase } from '../../application/dte/enviar-dte-al-receptor.use-case';

/**
 * CUANDO EL SII ACEPTA UNA FACTURA, SE LE MANDA AL CLIENTE.
 *
 * El evento llega dos veces (camino rápido y buzón); la llave por documento
 * del caso de uso hace que el correo salga una sola.
 *
 * NO LANZA. Si lanzara, el buzón reintentaría el evento entero, con las demás
 * reacciones a la aceptación (congelar la venta) incluidas, por un correo. Lo
 * que no salió queda anotado en la venta, que ofrece mandarlo a mano.
 */
@Injectable()
export class DteAceptadoAlClienteHandler implements OnModuleInit {
  private readonly logger = new Logger(DteAceptadoAlClienteHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly enviar: EnviarDteAlReceptorUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('dte.aceptado', (evento) => this.manejar(evento));
  }

  async manejar(evento: DomainEvent): Promise<void> {
    try {
      await this.enviar.alAceptarse(evento.aggregateId);
    } catch (error) {
      this.logger.error(
        `No se pudo mandar al cliente el documento ${evento.aggregateId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
