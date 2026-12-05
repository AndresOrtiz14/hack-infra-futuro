import { AbonarCuentaCorrienteUseCase } from './abonar-cuenta-corriente.use-case';
import { AplicarCobroPort } from '../ports/aplicar-cobro.port';
import { CuentaPorMedioPort } from '../ports/cuenta-por-medio.port';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaCorrienteClienteRepository } from '../../domain/repositories/cuenta-corriente-cliente.repository';
import { PagoMayorQueLaDeudaException } from '../../tesoreria.exceptions';

export interface CobrarLaLibretaInput {
  clienteId: string;
  /** Lo que le está pagando, en pesos. */
  monto: number;
  /**
   * A qué cuenta entra la plata. Si no viene (ni viene medio), solo se baja la
   * deuda.
   *
   * Es opcional porque hay abonos que NO son plata: un ajuste, una mercadería
   * que se le devolvió a cuenta, un perdón de deuda. Meterlos a la caja
   * inventaría un ingreso que nunca existió.
   */
  cuentaId?: string | null;
  medioPago?: string;
  /** Cómo se llama el cliente, para que el movimiento de caja se entienda. */
  nombreCliente?: string | null;
  /**
   * Clave de ESTE intento de pago, puesta por el que llama.
   *
   * Dos llamadas con la misma clave son el mismo pago: la segunda no baja la
   * deuda ni acredita la caja de nuevo. Antes la referencia se inventaba acá
   * adentro (`UniqueEntityId.crear()`), así que el doble toque del cajero
   * —la respuesta demora, toca Cobrar otra vez— bajaba la deuda dos veces Y
   * acreditaba la caja dos veces: plata perdida en los dos lados a la vez.
   * El abono manual de la misma pantalla ya aceptaba su referencia; a este
   * endpoint no se lo habían aplicado.
   */
  claveIdempotencia?: string;
  /**
   * Paga más de lo que debe y quien lo anota dijo que sí: lo que sobra le
   * queda a favor. Sin esto, un pago mayor que la deuda no se anota.
   */
  aceptaSaldoAFavor?: boolean;
}

/**
 * COBRAR LA LIBRETA: le baja la deuda al cliente Y la plata entra a la caja.
 *
 * Hasta ahora eran dos actos separados y el sistema se lo confesaba al
 * comerciante en la propia pantalla: "esto NO entra a la caja, si te pagó en
 * efectivo anótalo también en Caja". O sea, le pedía anotar el mismo pago dos
 * veces, todos los días. El que se olvidaba de la segunda mitad cerraba la caja
 * con plata de más y terminaba desconfiando del arqueo, que es lo único que ese
 * número tiene que lograr.
 *
 * UNA SOLA TRANSACCIÓN (`AplicarCobroPort.aplicar`, el mismo store atómico del
 * cobro): hasta este cambio eran dos transacciones —primero bajaba la deuda,
 * después entraba la plata— elegidas a propósito para que el fallo del segundo
 * paso dejara un sobrante visible en el cajón y no una pelea con el cliente.
 * Era el mal menor, pero seguía siendo un movimiento a medias: de los tres
 * caminos que mueven caja y deuda juntas, este era el único no atómico. Ahora
 * o pasan las dos cosas o no pasa ninguna, y el error le llega al cajero en la
 * misma respuesta para que reintente con la misma clave.
 */
/**
 * La referencia del abono que NO entró a la caja (ajuste, mercadería devuelta,
 * deuda perdonada). Es contrato con el front: por ella distingue una rebaja de
 * un pago en la cuenta del cliente.
 */
export const PREFIJO_REBAJA = 'rebaja:';

export class CobrarLaLibretaUseCase {
  constructor(
    private readonly abonar: AbonarCuentaCorrienteUseCase,
    private readonly aplicarCobro: AplicarCobroPort,
    private readonly cuentaPorMedio: CuentaPorMedioPort,
    private readonly cuentas: CuentaCorrienteClienteRepository,
  ) {}

  async execute(input: CobrarLaLibretaInput): Promise<void> {
    // La clave la trae el que llama; sin clave (clientes viejos del API) se
    // genera una, que protege del reintento del outbox pero NO del doble
    // toque — por eso el DTO la pide y el front la manda por intento.
    const clave = input.claveIdempotencia?.trim();
    const intento = clave !== undefined && clave !== '' ? clave : UniqueEntityId.crear().toString();
    const referencia = `fiado:${intento}`;

    await this.exigirQueNoPagueDeMas(input, [referencia, `${PREFIJO_REBAJA}${intento}`]);

    // Sin medio y sin cuenta, el pago no entra a ninguna caja (solo baja la
    // deuda): es el caso del ajuste que no mueve plata. Con medio, la cuenta
    // se resuelve desde la configuración (C1); con cuenta explícita, se respeta.
    const cuentaId = await this.cuentaDestino(input);
    if (cuentaId === null) {
      await this.abonar.execute({
        clienteId: input.clienteId,
        monto: input.monto,
        origen: 'ajuste',
        // `rebaja:` y no `fiado:`: en la cuenta del cliente, un pago de verdad y
        // una deuda perdonada se veían iguales. El prefijo es lo que le deja a
        // la pantalla decir "rebajado, no entró a la caja" (revisión del 15-09).
        referenciaId: `${PREFIJO_REBAJA}${intento}`,
      });
      return;
    }

    const quien = (input.nombreCliente ?? '').trim();
    // El store deja la referencia `cobro:fiado:{clave}` en el kardex de caja y
    // `fiado:{clave}` en el de la cta cte: el reintento con la misma clave es
    // un no-op entero, no una mitad.
    await this.aplicarCobro.aplicar({
      cobroId: referencia,
      clienteId: input.clienteId,
      cuentaDestinoId: cuentaId,
      monto: input.monto,
      medioPago: input.medioPago,
      concepto: quien === '' ? 'Pago de fiado' : `Pago de fiado: ${quien}`,
      // En el kardex del cliente esto es un ajuste, no un Cobro del agregado:
      // el kardex tiene que decir la verdad sobre de dónde salió cada línea.
      origen: 'ajuste',
    });
  }

  /**
   * UN PAGO MAYOR QUE LA DEUDA SE PREGUNTA (auditoría del 03-11-2026).
   *
   * El formulario abría con la deuda escrita y lo que se tecleaba se pegaba al
   * final: un pago de $5.000 sobre $21.750 quedó en $217.505.000, "entró a la
   * caja" y la vecina quedó con doscientos millones a favor, sin una pregunta.
   * Pagar de más puede ser cierto (deja plata adelantada), así que no se
   * prohíbe: se confirma con `aceptaSaldoAFavor`.
   *
   * El reintento del MISMO pago no pregunta: la deuda ya bajó con la primera
   * vuelta y compararla de nuevo diría que paga de más lo que ya pagó.
   */
  private async exigirQueNoPagueDeMas(input: CobrarLaLibretaInput, referencias: string[]): Promise<void> {
    if (input.aceptaSaldoAFavor === true) return;
    const cuenta = await this.cuentas.buscarPorClienteId(UniqueEntityId.desde(input.clienteId));
    if (cuenta === null || referencias.some((r) => cuenta.yaAplico(r))) return;
    const deuda = cuenta.saldoDeudor.pesos;
    if (input.monto > deuda) {
      throw new PagoMayorQueLaDeudaException(input.monto, deuda);
    }
  }

  private async cuentaDestino(input: CobrarLaLibretaInput): Promise<string | null> {
    if (input.cuentaId != null && input.cuentaId !== '') {
      return input.cuentaId;
    }
    if (input.medioPago != null && input.medioPago !== '') {
      return (await this.cuentaPorMedio.resolver(input.medioPago)).toString();
    }
    return null;
  }
}
