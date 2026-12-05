import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearCuentaCorrienteClienteUseCase } from '../../application/cuenta-corriente/crear-cuenta-corriente-cliente.use-case';

/** Forma real de `ClienteCreadoEvent` (`modules/soporte/clientes/domain/events/cliente-creado.event.ts`). */
interface ClienteCreadoDTO extends DomainEvent {
  nombre: string;
  rut: string | null;
  esConsumidorFinal: boolean;
}

/**
 * Escucha `cliente.creado` (módulo `clientes`) y abre la cuenta corriente del
 * cliente en saldo cero (spec.md). `aggregateId` del evento ES el clienteId.
 *
 * Idempotente: `CrearCuentaCorrienteClienteUseCase` no duplica la cuenta si
 * ya existe — necesario porque este handler puede correr dos veces por el
 * mismo evento (camino rápido + reintento del outbox, ver `domain-event-bus.ts`).
 */
@Injectable()
export class OnClienteCreadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnClienteCreadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crearCuentaCorriente: CrearCuentaCorrienteClienteUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('cliente.creado', (evento) => this.manejar(evento as ClienteCreadoDTO));
  }

  private async manejar(evento: ClienteCreadoDTO): Promise<void> {
    try {
      await this.crearCuentaCorriente.execute({ clienteId: evento.aggregateId });
    } catch (error) {
      this.logger.error(
        `Falló la apertura de la cuenta corriente para el cliente ${evento.aggregateId}`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }
  }
}
