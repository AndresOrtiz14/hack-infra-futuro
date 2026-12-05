import {
  AplicarCobroInput,
  AplicarCobroPort,
  ResultadoAplicarCobro,
  RevertirCobroInput,
} from '../../../application/ports/aplicar-cobro.port';
import { AplicarMovimientoCuentaUseCase } from '../../../application/cuenta/aplicar-movimiento-cuenta.use-case';
import { AbonarCuentaCorrienteUseCase } from '../../../application/cuenta-corriente/abonar-cuenta-corriente.use-case';
import { CargarCuentaCorrienteUseCase } from '../../../application/cuenta-corriente/cargar-cuenta-corriente.use-case';

/**
 * Cumple `AplicarCobroPort` haciendo las dos escrituras en secuencia.
 *
 * Es el doble para los tests unitarios, NO el de producción: la atomicidad la
 * da una transacción de Postgres (`AplicarCobroAtomicoStore`) y en memoria no
 * hay nada que la reproduzca. Acá lo que se prueba es el EFECTO — que la caja
 * suba y la deuda baje (o al revés en la anulación) —; que sea todo-o-nada se
 * verifica en e2e.
 */
export class AplicarCobroEnSecuencia implements AplicarCobroPort {
  constructor(
    private readonly aplicarMovimientoCuenta: AplicarMovimientoCuentaUseCase,
    private readonly abonarCtaCte: AbonarCuentaCorrienteUseCase,
    private readonly cargarCtaCte: CargarCuentaCorrienteUseCase,
  ) {}

  async aplicar(input: AplicarCobroInput): Promise<ResultadoAplicarCobro> {
    await this.aplicarMovimientoCuenta.execute({
      cuentaId: input.cuentaDestinoId,
      delta: input.monto,
      concepto: input.concepto,
      medioPago: input.medioPago,
      referenciaId: `cobro:${input.cobroId}`,
      fecha: input.fecha,
    });
    await this.abonarCtaCte.execute({
      clienteId: input.clienteId,
      monto: input.monto,
      origen: input.origen ?? 'cobro',
      referenciaId: input.cobroId,
    });
    return { estado: 'aplicado' };
  }

  /**
   * El espejo de la vuelta, también en secuencia. Cada mitad se protege con la
   * misma referencia `{cobroId}:anulacion` que el store real, así los tests de
   * reentrega ejercitan la idempotencia por mitad (la caja no se debita dos
   * veces, la deuda no vuelve dos veces).
   */
  async revertir(input: RevertirCobroInput): Promise<ResultadoAplicarCobro> {
    const referenciaReversion = `${input.cobroId}:anulacion`;
    await this.aplicarMovimientoCuenta.execute({
      cuentaId: input.cuentaDestinoId,
      delta: -input.monto,
      concepto: input.concepto,
      referenciaId: referenciaReversion,
    });
    await this.cargarCtaCte.execute({
      clienteId: input.clienteId,
      monto: input.monto,
      origen: 'anulacion',
      referenciaId: referenciaReversion,
    });
    return { estado: 'aplicado' };
  }
}
