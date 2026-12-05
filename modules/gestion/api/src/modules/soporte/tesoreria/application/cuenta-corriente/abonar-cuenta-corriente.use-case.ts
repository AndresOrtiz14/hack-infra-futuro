import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { OrigenMovimientoCtaCte } from '../../domain/value-objects/origen-movimiento-cta-cte.vo';
import { CuentaCorrienteClienteRepository } from '../../domain/repositories/cuenta-corriente-cliente.repository';
import { CuentaCorrienteNoEncontradaException } from '../../tesoreria.exceptions';

export interface AbonarCuentaCorrienteInput {
  clienteId: string;
  /** Monto del abono (> 0) en pesos CLP. */
  monto: number;
  /** Código de origen: 'venta' | 'nc' | 'nd' | 'cobro' | 'anulacion'. */
  origen: string;
  /** Id del documento que originó el abono (NC, cobro, o venta anulada). */
  referenciaId: string;
  fecha?: Date;
}

/**
 * Reduce la deuda del cliente (RN-01: deja un `MovimientoCtaCte` de tipo
 * 'abono'). La usan `OnCobroRegistradoHandler` (origen 'cobro'),
 * `OnNotaCreditoEmitidaHandler` (origen 'nc') y `OnComprobanteAnuladoHandler`
 * (origen 'anulacion', reversa de una venta).
 *
 * Idempotente por `referenciaId` (ver `CargarCuentaCorrienteUseCase`).
 */
export class AbonarCuentaCorrienteUseCase {
  constructor(
    private readonly cuentas: CuentaCorrienteClienteRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: AbonarCuentaCorrienteInput): Promise<void> {
    // Todo adentro de la sección crítica: leer con lock, chequear la
    // referencia, aplicar y escribir. Antes se leía sin lock y se reescribía el
    // kardex entero, así que dos escrituras a la vez sobre el mismo cliente se
    // pisaban y un movimiento desaparecía junto con su saldo.
    const resultado = await this.cuentas.aplicarMovimientoAtomico(
      UniqueEntityId.desde(input.clienteId),
      input.referenciaId,
      (cuenta) =>
        cuenta.abonar(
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
