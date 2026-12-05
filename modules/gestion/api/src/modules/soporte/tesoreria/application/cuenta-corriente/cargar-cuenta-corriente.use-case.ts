import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { OrigenMovimientoCtaCte } from '../../domain/value-objects/origen-movimiento-cta-cte.vo';
import { CuentaCorrienteClienteRepository } from '../../domain/repositories/cuenta-corriente-cliente.repository';
import { CuentaCorrienteNoEncontradaException } from '../../tesoreria.exceptions';

export interface CargarCuentaCorrienteInput {
  clienteId: string;
  /** Monto del cargo (> 0) en pesos CLP. */
  monto: number;
  /** Código de origen: 'venta' | 'nc' | 'nd' | 'cobro' | 'anulacion'. */
  origen: string;
  /** Id del documento que originó el cargo (venta, ND, o cobro anulado). */
  referenciaId: string;
  fecha?: Date;
}

/**
 * Aumenta la deuda del cliente (RN-01: deja un `MovimientoCtaCte` de tipo
 * 'cargo'). La usan `OnComprobanteEmitidoHandler` (origen 'venta'),
 * `OnNotaDebitoEmitidaHandler` (origen 'nd') y `OnCobroAnuladoHandler`
 * (origen 'anulacion', reversa de un cobro).
 *
 * Idempotente por `referenciaId`: si esa referencia ya generó un movimiento
 * en esta cuenta, no vuelve a aplicarlo (ver `CuentaCorrienteCliente.yaAplico`
 * — necesario porque los handlers de eventos pueden invocarse dos veces).
 */
export class CargarCuentaCorrienteUseCase {
  constructor(
    private readonly cuentas: CuentaCorrienteClienteRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: CargarCuentaCorrienteInput): Promise<void> {
    // Todo adentro de la sección crítica: leer con lock, chequear la
    // referencia, aplicar y escribir. Antes se leía sin lock y se reescribía el
    // kardex entero, así que dos escrituras a la vez sobre el mismo cliente se
    // pisaban y un movimiento desaparecía junto con su saldo.
    const resultado = await this.cuentas.aplicarMovimientoAtomico(
      UniqueEntityId.desde(input.clienteId),
      input.referenciaId,
      (cuenta) =>
        cuenta.cargar(
          Money.desdePesos(input.monto),
          OrigenMovimientoCtaCte.desdeCodigo(input.origen),
          input.referenciaId,
          input.fecha ?? new Date(),
        ),
    );

    if (resultado.estado === 'cuenta-no-encontrada') {
      throw new CuentaCorrienteNoEncontradaException(input.clienteId);
    }
    if (resultado.estado === 'ya-aplicado') {
      return; // reentrega del mismo evento: no se aplica de nuevo.
    }
    // Después de commitear: el repositorio ya dejó los eventos en el outbox.
    await this.publisher.publish(resultado.cuenta.pullDomainEvents());
  }
}
