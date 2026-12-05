import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import { MovimientoCuentaRepository } from '../../domain/repositories/movimiento-cuenta.repository';
import { CuentaNoEncontradaException, RetiroInvalidoException } from '../../tesoreria.exceptions';
import { PREFIJO_CONCEPTO_RETIRO, PREFIJO_REFERENCIA_RETIRO } from './retirar-del-cajon.use-case';

export interface AnularRetiroDelCajonInput {
  cuentaId: string;
  /** El movimiento del kardex que dejó el "Sacar plata". */
  movimientoId: string;
}

export interface AnularRetiroDelCajonOutput {
  saldo: number;
  concepto: string;
}

/** La reversa se reconoce por la referencia del retiro con este prefijo delante. */
export const PREFIJO_REFERENCIA_ANULACION_RETIRO = 'anula-';
export const PREFIJO_CONCEPTO_RETIRO_ANULADO = 'Retiro anulado: ';

/**
 * ANULAR UN "SAQUÉ PLATA" MAL ANOTADO, con un movimiento de reversa.
 *
 * Nunca se borra ni se edita el retiro: se anota al lado la entrada del mismo
 * monto en efectivo, con referencia `anula-retiro:{clave}`. Lo que debería
 * haber en el cajón vuelve a lo de antes, y el kardex y el papel del cierre
 * cuentan las dos cosas: que se anotó y que se anuló.
 *
 * Solo retiros del turno ABIERTO: uno de un turno cerrado ya quedó en su cierre,
 * y corregirlo es reabrir ese cierre (con la clave del dueño), no esto.
 *
 * Una sola vez por retiro: la referencia es fija, así que dos toques (o un
 * reintento) dejan una sola reversa. Sin clave de supervisor, como el retiro:
 * anular sube lo que debería haber en el cajón, así que no sirve para tapar
 * plata que falta.
 */
export class AnularRetiroDelCajonUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly movimientos: MovimientoCuentaRepository,
    private readonly cierres: CierreCajaRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: AnularRetiroDelCajonInput): Promise<AnularRetiroDelCajonOutput> {
    const cuentaId = UniqueEntityId.desde(input.cuentaId);
    const turno = await this.cierres.buscarAbiertoPorCuenta(cuentaId);
    if (turno == null) {
      throw new RetiroInvalidoException(
        'No hay un turno abierto en esta caja: un "Sacar plata" de un turno cerrado se corrige reabriendo ese cierre',
      );
    }
    const delTurno = await this.movimientos.listarPorCuenta(cuentaId, { desde: turno.fecha });
    const retiro = delTurno.find((m) => m.id.toString() === input.movimientoId);
    if (retiro === undefined) {
      throw new RetiroInvalidoException(
        'Ese "Sacar plata" no es del turno abierto: si es de un turno cerrado, se corrige reabriendo ese cierre',
      );
    }
    if (!retiro.referenciaId?.startsWith(PREFIJO_REFERENCIA_RETIRO) || !retiro.delta.esNegativo()) {
      throw new RetiroInvalidoException('Solo se puede anular un "Sacar plata"');
    }

    const motivo = retiro.concepto.startsWith(PREFIJO_CONCEPTO_RETIRO)
      ? retiro.concepto.slice(PREFIJO_CONCEPTO_RETIRO.length)
      : retiro.concepto;
    const concepto = `${PREFIJO_CONCEPTO_RETIRO_ANULADO}${motivo}`.slice(0, 200);
    const referenciaId = `${PREFIJO_REFERENCIA_ANULACION_RETIRO}${retiro.referenciaId}`;
    const monto = retiro.delta.negado();

    const resultado = await this.cuentas.aplicarMovimientoAtomico(cuentaId, referenciaId, (cuenta) => {
      cuenta.aplicarMovimiento(monto, concepto);
      return MovimientoCuenta.crear({
        cuentaId: cuenta.id,
        delta: monto,
        concepto,
        saldoResultante: cuenta.saldo,
        referenciaId,
        medioPago: MedioPago.desdeCodigo('efectivo'),
      });
    });
    if (resultado.estado === 'cuenta-no-encontrada') {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    if (resultado.estado === 'ya-aplicado') {
      const cuenta = await this.cuentas.buscarPorId(cuentaId);
      return { saldo: cuenta?.saldo.pesos ?? 0, concepto };
    }
    await this.publisher.publish(resultado.cuenta.pullDomainEvents());
    return { saldo: resultado.cuenta.saldo.pesos, concepto };
  }
}
