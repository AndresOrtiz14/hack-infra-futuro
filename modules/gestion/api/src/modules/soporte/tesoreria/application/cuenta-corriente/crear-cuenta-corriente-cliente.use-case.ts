import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { CuentaCorrienteCliente } from '../../domain/entities/cuenta-corriente-cliente.entity';
import { CuentaCorrienteClienteRepository } from '../../domain/repositories/cuenta-corriente-cliente.repository';

export interface CrearCuentaCorrienteClienteInput {
  clienteId: string;
}

export interface CrearCuentaCorrienteClienteOutput {
  id: string;
}

/**
 * Crea la cuenta corriente (cuentas por cobrar) de un cliente en saldo cero.
 * Reacciona a `cliente.creado` (`OnClienteCreadoHandler`). Idempotente: si el
 * cliente ya tiene cuenta corriente (re-entrega del evento por el outbox, o
 * el cliente ya existía), devuelve la existente sin crear una duplicada ni
 * volver a publicar `cuenta-corriente.creada`.
 */
export class CrearCuentaCorrienteClienteUseCase {
  constructor(
    private readonly cuentas: CuentaCorrienteClienteRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: CrearCuentaCorrienteClienteInput): Promise<CrearCuentaCorrienteClienteOutput> {
    const clienteId = UniqueEntityId.desde(input.clienteId);
    const existente = await this.cuentas.buscarPorClienteId(clienteId);
    if (existente != null) {
      return { id: existente.id.toString() };
    }
    const cuenta = CuentaCorrienteCliente.crear({ clienteId });
    await this.cuentas.guardar(cuenta);
    await this.publisher.publish(cuenta.pullDomainEvents());
    return { id: cuenta.id.toString() };
  }
}
