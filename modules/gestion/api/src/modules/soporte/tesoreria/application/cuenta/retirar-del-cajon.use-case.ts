import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import {
  MotivoObligatorioException,
  CuentaNoEncontradaException,
  RetiroInvalidoException,
} from '../../tesoreria.exceptions';

export interface RetirarDelCajonInput {
  /** La cuenta de efectivo del local. */
  cuentaId: string;
  monto: number;
  /** Para qué salió la plata: "pan", "gasfíter". Obligatorio (C5-RN1). */
  motivo: string;
  /** Dos llamadas con la misma clave son UN solo retiro. */
  claveDeRetiro?: string;
  /**
   * El que saca no es administrador: cuenta a ciegas, así que el error de
   * "sacar de más" no le dice cuánto queda. Si no, bastaba con probar montos
   * hasta que pasara para saber lo que debería haber en el cajón.
   */
  aCiegas?: boolean;
}

export interface RetirarDelCajonOutput {
  saldo: number;
  /** El concepto con que quedó en el kardex: "Retiro: pan". */
  concepto: string;
}

/** Los retiros del turno se reconocen en el kardex por este prefijo de referencia. */
export const PREFIJO_REFERENCIA_RETIRO = 'retiro:';
export const PREFIJO_CONCEPTO_RETIRO = 'Retiro: ';

/**
 * SACAR PLATA DEL CAJÓN (C5-RF1): el "paid out" del rubro. El pan de la
 * mañana, el gasfíter, la propina del repartidor: plata que sale del negocio
 * en efectivo, y que sin motivo anotado es el descuadre "inexplicable" más
 * común que hay.
 *
 * NO es una levantada (esa mueve plata entre cuentas del negocio) ni un gasto
 * de compras (no tiene categoría ni proveedor; si el dueño lo quiere como
 * gasto, lo registra en Gastos, que ya resta de la cuenta). Es una SALIDA DE
 * EFECTIVO con motivo, `medioPago = efectivo` y referencia `retiro:{clave}`:
 * el arqueo ya cuenta las salidas de efectivo, así que el cajón cuadra solo,
 * y el detalle del cierre y el ticket la listan por el prefijo.
 *
 * Solo con el turno abierto (un retiro fuera de turno no tiene dónde
 * mostrarse) y nunca por más de lo que hay (validado ADENTRO del lock, como
 * la levantada). Sin clave de supervisor: es rutina de mostrador; el motivo y
 * el rastro alcanzan.
 */
export class RetirarDelCajonUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly cierres: CierreCajaRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: RetirarDelCajonInput): Promise<RetirarDelCajonOutput> {
    const motivo = (input.motivo ?? '').trim();
    if (motivo.length === 0) {
      throw new MotivoObligatorioException('sacar plata del cajón');
    }
    const monto = Money.desdePesos(input.monto);
    if (monto.esNegativo() || monto.esCero()) {
      throw new RetiroInvalidoException('Lo que sacas tiene que ser mayor que cero');
    }
    const cuentaId = UniqueEntityId.desde(input.cuentaId);
    const turno = await this.cierres.buscarAbiertoPorCuenta(cuentaId);
    if (turno == null) {
      throw new RetiroInvalidoException('No hay un turno abierto en esta caja: abre la caja antes de sacar plata');
    }
    const concepto = `${PREFIJO_CONCEPTO_RETIRO}${motivo}`.slice(0, 200);
    const referenciaId = `${PREFIJO_REFERENCIA_RETIRO}${input.claveDeRetiro?.trim() || UniqueEntityId.crear().toString()}`;

    const resultado = await this.cuentas.aplicarMovimientoAtomico(cuentaId, referenciaId, (cuenta) => {
      // Adentro del lock: el único lugar donde el saldo que se lee es el que se escribe.
      if (cuenta.saldo.pesos < monto.pesos) {
        throw new RetiroInvalidoException(
          input.aCiegas
            ? 'Eso es más de lo que hay en el cajón: revisa el monto'
            : `No puedes sacar más de lo que hay: en ${cuenta.nombre} quedan $${cuenta.saldo.pesos.toLocaleString('es-CL')}`,
        );
      }
      cuenta.aplicarMovimiento(monto.negado(), concepto);
      return MovimientoCuenta.crear({
        cuentaId: cuenta.id,
        delta: monto.negado(),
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
