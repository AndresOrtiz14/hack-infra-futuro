import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import {
  CuentaNoEncontradaException,
  MotivoObligatorioException,
  RetiroInvalidoException,
} from '../../tesoreria.exceptions';

export interface AjustarSaldoDeCuentaInput {
  cuentaId: string;
  /** Positivo pone plata, negativo la saca. */
  delta: number;
  /** Por qué. Obligatorio: sin motivo no queda rastro. */
  motivo: string;
  /** Dos llamadas con la misma clave son UN solo ajuste. */
  claveDeAjuste?: string;
  /** Quien lo pide cuenta el cajón a ciegas: el error no le dice cuánto hay. */
  aCiegas?: boolean;
}

export interface AjustarSaldoDeCuentaOutput {
  saldo: number;
  /** "Puso plata: vuelto del banco". */
  concepto: string;
}

/** Los "Poner o sacar plata" se reconocen en el kardex por este prefijo: así se pueden anular. */
export const PREFIJO_REFERENCIA_AJUSTE = 'ajuste-manual:';

/**
 * PONER O SACAR PLATA DE UNA CUENTA, con motivo y con rastro.
 *
 * La tarjeta de cada cuenta en Caja movía plata con el movimiento genérico: el
 * concepto se rellenaba solo ("Sacó plata"), no quedaba en la bitácora, no
 * estaba atado al turno y no había forma de anularlo. Era la puerta más ancha
 * para que la plata saliera del sistema sin explicación.
 *
 * Ahora: motivo obligatorio, referencia `ajuste-manual:{clave}` (para poder
 * anularlo y para no duplicarlo con un doble toque), y en una CAJA solo con el
 * turno abierto y en efectivo: así entra al cuadre del turno y sale en su papel.
 * La bitácora la anota el endpoint (`@Auditar`).
 */
export class AjustarSaldoDeCuentaUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly cierres: CierreCajaRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: AjustarSaldoDeCuentaInput): Promise<AjustarSaldoDeCuentaOutput> {
    const motivo = (input.motivo ?? '').trim();
    if (motivo.length === 0) {
      throw new MotivoObligatorioException('poner o sacar plata');
    }
    const delta = Money.desdePesos(input.delta);
    if (delta.esCero()) {
      throw new RetiroInvalidoException('El monto tiene que ser distinto de cero');
    }
    const cuentaId = UniqueEntityId.desde(input.cuentaId);
    const cuenta = await this.cuentas.buscarPorId(cuentaId);
    if (cuenta === null) {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    const esCaja = cuenta.tipo.esCaja();
    if (esCaja && (await this.cierres.buscarAbiertoPorCuenta(cuentaId)) === null) {
      throw new RetiroInvalidoException(
        `Abre la caja antes de poner o sacar plata de ${cuenta.nombre}: así queda en el cuadre del turno`,
      );
    }
    const concepto = `${delta.esNegativo() ? 'Sacó plata' : 'Puso plata'}: ${motivo}`.slice(0, 200);
    const referenciaId = `${PREFIJO_REFERENCIA_AJUSTE}${input.claveDeAjuste?.trim() || UniqueEntityId.crear().toString()}`;

    const resultado = await this.cuentas.aplicarMovimientoAtomico(cuentaId, referenciaId, (c) => {
      // DE UNA CAJA NO SE SACA MÁS DE LO QUE HAY (auditoría del 12-11, S24),
      // igual que en el retiro: con $10.000 en el cajón, "sacó plata" por
      // $1.000.000 lo dejaba en $990.000 negativos. Adentro del lock, que es
      // donde el saldo que se lee es el que se escribe. El banco no se toca:
      // ahí un saldo negativo puede ser un sobregiro de verdad.
      if (esCaja && delta.esNegativo() && c.saldo.sumar(delta).esNegativo()) {
        throw new RetiroInvalidoException(
          input.aCiegas
            ? 'Eso es más de lo que hay en el cajón: revisa el monto'
            : `No puedes sacar más de lo que hay: en ${c.nombre} quedan $${c.saldo.pesos.toLocaleString('es-CL')}`,
        );
      }
      c.aplicarMovimiento(delta, concepto);
      return MovimientoCuenta.crear({
        cuentaId: c.id,
        delta,
        concepto,
        saldoResultante: c.saldo,
        referenciaId,
        // En una caja es plata del cajón; en el banco no hay billetes que contar.
        medioPago: esCaja ? MedioPago.desdeCodigo('efectivo') : null,
      });
    });
    if (resultado.estado === 'cuenta-no-encontrada') {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    if (resultado.estado === 'ya-aplicado') {
      const ahora = await this.cuentas.buscarPorId(cuentaId);
      return { saldo: ahora?.saldo.pesos ?? 0, concepto };
    }
    await this.publisher.publish(resultado.cuenta.pullDomainEvents());
    return { saldo: resultado.cuenta.saldo.pesos, concepto };
  }
}
