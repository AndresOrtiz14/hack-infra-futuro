import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { MovimientoCuentaRepository } from '../../domain/repositories/movimiento-cuenta.repository';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { medioPagoDesde } from './medio-pago-acl';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { CuentaNoEncontradaException } from '../../tesoreria.exceptions';

export interface AplicarMovimientoCuentaInput {
  cuentaId: string;
  /** Delta en CLP: positivo suma (ingreso), negativo resta (egreso). */
  delta: number;
  concepto: string;
  /**
   * Id del documento origen (`compra:{facturaId}`, `gasto:{gastoId}`,
   * `gasto-anulacion:{gastoId}`…), OPCIONAL: la usan los handlers de eventos
   * para ser idempotentes ante reentrega (ver `DomainEventBus`) — si ya
   * existe un movimiento con esa referencia, el egreso se ignora (no-op) en
   * vez de duplicarse. El uso manual desde HTTP no la manda y funciona
   * exactamente igual que antes.
   */
  referenciaId?: string;
  /** Con qué se pagó. Lo usa el arqueo para separar el efectivo del resto. */
  medioPago?: string;
  /**
   * Cuándo cuenta el movimiento, si no es ahora. El arqueo lo ubica en su turno
   * por esta hora: la usa quien registra algo que pasó antes (el redondeo y el
   * cobro de una venta de la caja instalada que subió tarde). Sin esto, ahora.
   */
  fecha?: Date;
}

/**
 * Aplica un movimiento a la cuenta (mismo agregado que consumen los eventos de
 * cobros/gastos). Publica `cuenta.movimiento_aplicado` y, si queda negativa,
 * `cuenta.en_descubierto`.
 *
 * El saldo y su testigo del kardex se escriben JUNTOS, dentro de la sección
 * crítica de `CuentaRepository.aplicarMovimientoAtomico`. Antes eran dos
 * transacciones separadas y de ahí salían las dos fallas que este diseño
 * cierra: un crash en el medio dejaba el saldo movido sin fila que lo
 * explicara (y el reintento lo volvía a aplicar), y dos movimientos
 * concurrentes con referencias distintas se pisaban el saldo.
 */
export class AplicarMovimientoCuentaUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly movimientos: MovimientoCuentaRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: AplicarMovimientoCuentaInput): Promise<void> {
    // ATAJO, no la garantía (ver el puerto del kardex): evita tomar el lock de
    // la caja en cada reentrega del outbox. La garantía real es el chequeo
    // bajo lock, adentro.
    if (input.referenciaId != null && (await this.movimientos.existeConReferencia(input.referenciaId))) {
      return;
    }

    const resultado = await this.cuentas.aplicarMovimientoAtomico(
      UniqueEntityId.desde(input.cuentaId),
      input.referenciaId ?? null,
      (cuenta) => {
        // `Money.desdePesos` va ADENTRO del callback a propósito: construido
        // afuera, una cuenta inexistente con delta inválido pasaría de 404 a
        // 400 y cambiaría el contrato HTTP.
        const delta = Money.desdePesos(input.delta);
        cuenta.aplicarMovimiento(delta, input.concepto);
        return MovimientoCuenta.crear({
          cuentaId: cuenta.id,
          delta,
          concepto: input.concepto.trim(),
          saldoResultante: cuenta.saldo,
          referenciaId: input.referenciaId ?? null,
          // Se traduce con el ACL y no con `desdeCodigo` directo: `compras`
          // habla otro vocabulario ('tarjeta') y lanzar acá dejaría el gasto
          // sin descontar de la caja para siempre. Es función pura, así que
          // puede correr dentro del lock.
          medioPago: input.medioPago ? medioPagoDelCodigo(input.medioPago) : null,
          fecha: input.fecha,
        });
      },
    );

    if (resultado.estado === 'cuenta-no-encontrada') {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    if (resultado.estado === 'ya-aplicado') {
      return;
    }
    await this.publisher.publish(resultado.cuenta.pullDomainEvents());
  }
}

/** Traduce el código externo a VO, o null si no se reconoce (nunca lanza). */
function medioPagoDelCodigo(codigo: string): MedioPago | null {
  const traducido = medioPagoDesde(codigo);
  return traducido ? MedioPago.desdeCodigo(traducido) : null;
}
