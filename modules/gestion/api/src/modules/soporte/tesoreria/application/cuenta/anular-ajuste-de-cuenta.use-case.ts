import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import { MovimientoCuentaRepository } from '../../domain/repositories/movimiento-cuenta.repository';
import { CuentaNoEncontradaException, RetiroInvalidoException } from '../../tesoreria.exceptions';
import { PREFIJO_REFERENCIA_AJUSTE } from './ajustar-saldo-de-cuenta.use-case';

export interface AnularAjusteDeCuentaInput {
  cuentaId: string;
  movimientoId: string;
}

export interface AnularAjusteDeCuentaOutput {
  saldo: number;
  concepto: string;
}

/** Hasta cuándo se puede anular un "Poner o sacar plata" de una cuenta que no es caja. */
const DIAS_PARA_ANULAR = 31;

/**
 * ANULAR UN "PONER O SACAR PLATA" MAL ANOTADO, con un movimiento de reversa
 * (`anula-ajuste-manual:{clave}`). Nunca se borra ni se edita: quedan los dos.
 *
 * En una caja, solo los del turno ABIERTO: uno de un turno cerrado ya quedó en
 * su cierre y se corrige reabriendo ese cierre. En el banco o una billetera,
 * hasta un mes después. Una sola vez por movimiento.
 */
export class AnularAjusteDeCuentaUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly movimientos: MovimientoCuentaRepository,
    private readonly cierres: CierreCajaRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: AnularAjusteDeCuentaInput, ahora: Date = new Date()): Promise<AnularAjusteDeCuentaOutput> {
    const cuentaId = UniqueEntityId.desde(input.cuentaId);
    const cuenta = await this.cuentas.buscarPorId(cuentaId);
    if (cuenta === null) {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    let desde: Date;
    if (cuenta.tipo.esCaja()) {
      const turno = await this.cierres.buscarAbiertoPorCuenta(cuentaId);
      if (turno === null) {
        throw new RetiroInvalidoException(
          'No hay un turno abierto en esta caja: lo de un turno cerrado se corrige reabriendo ese cierre',
        );
      }
      desde = turno.fecha;
    } else {
      desde = new Date(ahora.getTime() - DIAS_PARA_ANULAR * 24 * 60 * 60 * 1000);
    }
    const candidatos = await this.movimientos.listarPorCuenta(cuentaId, { desde });
    const original = candidatos.find((m) => m.id.toString() === input.movimientoId);
    if (original === undefined) {
      throw new RetiroInvalidoException(
        cuenta.tipo.esCaja()
          ? 'Ese movimiento no es del turno abierto: si es de un turno cerrado, se corrige reabriendo ese cierre'
          : `Ese movimiento tiene más de ${DIAS_PARA_ANULAR} días o no es de esta cuenta`,
      );
    }
    if (!original.referenciaId?.startsWith(PREFIJO_REFERENCIA_AJUSTE)) {
      throw new RetiroInvalidoException('Solo se puede anular un "Poner o sacar plata"');
    }
    const concepto = `Anulado: ${original.concepto}`.slice(0, 200);
    const referenciaId = `anula-${original.referenciaId}`;
    const delta = original.delta.negado();

    const resultado = await this.cuentas.aplicarMovimientoAtomico(cuentaId, referenciaId, (c) => {
      c.aplicarMovimiento(delta, concepto);
      return MovimientoCuenta.crear({
        cuentaId: c.id,
        delta,
        concepto,
        saldoResultante: c.saldo,
        referenciaId,
        medioPago: original.medioPago,
      });
    });
    if (resultado.estado === 'cuenta-no-encontrada') {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    if (resultado.estado === 'ya-aplicado') {
      const despues = await this.cuentas.buscarPorId(cuentaId);
      return { saldo: despues?.saldo.pesos ?? 0, concepto };
    }
    await this.publisher.publish(resultado.cuenta.pullDomainEvents());
    return { saldo: resultado.cuenta.saldo.pesos, concepto };
  }
}
