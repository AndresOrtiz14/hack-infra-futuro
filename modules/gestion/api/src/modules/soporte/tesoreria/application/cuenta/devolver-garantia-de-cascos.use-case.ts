import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { MovimientoCuentaRepository } from '../../domain/repositories/movimiento-cuenta.repository';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import { GarantiaDelEnvasePort } from '../ports/garantia-del-envase.port';
import { CuentaNoEncontradaException, DevolucionDeGarantiaInvalidaException } from '../../tesoreria.exceptions';

export interface DevolverGarantiaDeCascosInput {
  /** La caja de efectivo del local. */
  cuentaId: string;
  /** El producto del casco (la cerveza retornable), que dice cuánto vale cada uno. */
  productoId: string;
  /** Cuántos cascos trajo. */
  cantidad: number;
  /** Dos llamadas con la misma clave son UNA sola devolución. */
  claveDeDevolucion?: string;
  /** Quien la hace no es administrador: el error de "no alcanza" no le dice cuánto hay. */
  aCiegas?: boolean;
}

export interface DevolverGarantiaDeCascosOutput {
  saldo: number;
  /** Lo que salió del cajón. */
  monto: number;
  /** Cómo quedó en el kardex: "Devolución de garantía: 6 cascos de Cerveza 1 L". */
  concepto: string;
}

/** Las devoluciones de garantía se reconocen en el kardex por este prefijo. */
export const PREFIJO_REFERENCIA_GARANTIA = 'garantia-envase:';
export const PREFIJO_CONCEPTO_GARANTIA = 'Devolución de garantía: ';

/** Más que esto no lo trae nadie de una vez: es un error de tipeo. */
const CASCOS_MAXIMOS = 999;

/**
 * DEVOLVER LA GARANTÍA DE LOS CASCOS SIN COMPRA (#31 de la lista del 29-11).
 *
 * El cliente trae 6 cascos y no compra nada: hay que pagarle lo que dejó de
 * garantía. No había botón, así que el cajero sacaba la plata a mano como un
 * retiro suelto (o no le pagaba), y el cierre no sabía de qué era esa salida.
 *
 * Es una SALIDA DE EFECTIVO del turno abierto, como el retiro, pero con su
 * propio concepto y su referencia `garantia-envase:{clave}`: en el kardex y en
 * el cierre se lee como devolución de garantía. El monto lo pone el servidor
 * con el depósito del envase del producto, no el que aprieta el botón.
 */
export class DevolverGarantiaDeCascosUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly cierres: CierreCajaRepository,
    private readonly envases: GarantiaDelEnvasePort,
    private readonly publisher: EventPublisher,
    /** Para el reintento: lo que salió la primera vez está en el kardex. */
    private readonly movimientos: MovimientoCuentaRepository,
  ) {}

  async execute(input: DevolverGarantiaDeCascosInput): Promise<DevolverGarantiaDeCascosOutput> {
    if (!Number.isInteger(input.cantidad) || input.cantidad < 1 || input.cantidad > CASCOS_MAXIMOS) {
      throw new DevolucionDeGarantiaInvalidaException(`Escribe cuántos cascos trajo, entre 1 y ${CASCOS_MAXIMOS}`);
    }
    const envase = await this.envases.de(input.productoId);
    if (envase === null) {
      throw new DevolucionDeGarantiaInvalidaException('Ese producto no tiene envase retornable: elige el del casco que trajo');
    }
    const monto = Money.desdePesos(envase.deposito * input.cantidad);
    const cuentaId = UniqueEntityId.desde(input.cuentaId);
    const turno = await this.cierres.buscarAbiertoPorCuenta(cuentaId);
    if (turno == null) {
      throw new DevolucionDeGarantiaInvalidaException('No hay un turno abierto en esta caja: abre la caja antes de devolver cascos');
    }
    const cascos = input.cantidad === 1 ? '1 casco' : `${input.cantidad} cascos`;
    const concepto = `${PREFIJO_CONCEPTO_GARANTIA}${cascos} de ${envase.nombre}`.slice(0, 200);
    const referenciaId = `${PREFIJO_REFERENCIA_GARANTIA}${input.claveDeDevolucion?.trim() || UniqueEntityId.crear().toString()}`;

    const resultado = await this.cuentas.aplicarMovimientoAtomico(cuentaId, referenciaId, (cuenta) => {
      // Adentro del lock, como el retiro: el saldo que se lee es el que se escribe.
      if (cuenta.saldo.pesos < monto.pesos) {
        throw new DevolucionDeGarantiaInvalidaException(
          input.aCiegas
            ? 'No alcanza lo que hay en el cajón para devolver esa garantía: revisa la cantidad'
            : `No alcanza: en ${cuenta.nombre} quedan $${cuenta.saldo.pesos.toLocaleString('es-CL')}`,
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
      // LO QUE SALIÓ LA PRIMERA VEZ, no lo que daría este intento (hallazgo C
      // de la revisión del 30-11): si tras un corte la cajera corrigió la
      // cantidad y reintentó con la misma clave, la plata salió una sola vez,
      // con la cantidad de la primera, y eso es lo que la pantalla tiene que
      // decir o el cierre marca un faltante que nadie entiende.
      const anotado = await this.movimientos.buscarPorReferencia(referenciaId);
      const cuenta = await this.cuentas.buscarPorId(cuentaId);
      return {
        saldo: cuenta?.saldo.pesos ?? 0,
        monto: anotado === null ? monto.pesos : -anotado.delta.pesos,
        concepto: anotado?.concepto ?? concepto,
      };
    }
    await this.publisher.publish(resultado.cuenta.pullDomainEvents());
    return { saldo: resultado.cuenta.saldo.pesos, monto: monto.pesos, concepto };
  }
}
