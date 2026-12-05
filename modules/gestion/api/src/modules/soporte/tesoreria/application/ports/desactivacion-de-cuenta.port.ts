import { UniqueEntityId } from '@shared/domain/unique-entity-id';

/**
 * SACAR UNA CUENTA DE CIRCULACIÓN, CON TODAS LAS COMPROBACIONES BAJO EL MISMO
 * CANDADO DE FILA QUE USA EL MOVIMIENTO (P7).
 *
 * Desactivar parecía inofensivo y era el guardado más peligroso del módulo,
 * por tres puertas distintas:
 *
 *  1. El dominio exige saldo $0, pero el saldo se comprobaba sobre una lectura
 *     SIN lock: un cobro entraba en la ventana y el guardado de la fila entera
 *     escribía `saldo_actual = 0` encima — plata que el sistema dejaba de
 *     reconocer, con el movimiento todavía en el kardex.
 *  2. "No tiene turno abierto" se comprobaba en otra transacción que la que
 *     escribía: el cruce con una apertura simultánea dejaba una caja apagada
 *     con el turno vivo (el estado que costó once días sin poder abrir ni
 *     cerrar caja en un cliente real).
 *  3. Nadie miraba si la cuenta era DESTINO de un medio de pago: el agujero
 *     del 23-08 (15 cobros por $53.391 "pagados" sin entrar a ninguna caja).
 *
 * La implementación toma la fila de la cuenta con FOR UPDATE y, DENTRO de esa
 * transacción: relee el saldo (el dominio decide con el dato fresco), verifica
 * el turno abierto, verifica el mapa medio → cuenta, y escribe SOLO las
 * columnas de configuración. Quien abre caja y quien guarda el mapa toman el
 * mismo candado, así que el cruce lo gana uno solo.
 *
 * Lanza `CuentaNoEncontradaException`, `CuentaConSaldoException`,
 * `CuentaConTurnoAbiertoException` o `CuentaEsDestinoDeMedioException`.
 * Desactivar una cuenta ya inactiva es no-op (idempotente).
 */
export abstract class DesactivacionDeCuentaPort {
  abstract desactivar(cuentaId: UniqueEntityId): Promise<void>;
}
