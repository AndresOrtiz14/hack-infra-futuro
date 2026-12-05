import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DesactivacionDeCuentaPort } from '../ports/desactivacion-de-cuenta.port';
import { ConfirmacionDeIdentidadPort } from '../ports/confirmacion-de-identidad.port';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { ClaveIncorrectaException, CuentaNoEncontradaException } from '../../tesoreria.exceptions';

export interface DesactivarCuentaInput {
  cuentaId: string;
  /** La clave de un ADMIN activo, tipeada de nuevo: lo mismo que pide eliminar. */
  clave: string;
}

/**
 * Desactiva una cuenta. Las CUATRO condiciones (que exista, saldo $0, sin
 * turno abierto, y que no sea destino de ningún medio de pago) las verifica
 * `DesactivacionDeCuentaPort` DENTRO de la misma transacción que escribe, con
 * la fila de la cuenta tomada con lock — ver el contrato del puerto.
 *
 * Pide la clave de un administrador, igual que `EliminarCuentaUseCase`: las
 * dos sacan la cuenta de la operación diaria, y esta era la puerta lateral sin
 * clave. Primero se mira que la cuenta exista y recién después la clave, para
 * que un id inventado no sirva para adivinar claves.
 *
 * Antes este caso de uso comprobaba con lecturas sueltas y guardaba la fila
 * entera: el cruce con un cobro pisaba el saldo con $0, el cruce con una
 * apertura dejaba la caja apagada con el turno vivo (once días sin poder abrir
 * ni cerrar caja en un cliente real), y nadie miraba el mapa medio → cuenta
 * (el agujero de los $53.391 del 23-08).
 */
export class DesactivarCuentaUseCase {
  constructor(
    private readonly desactivacion: DesactivacionDeCuentaPort,
    private readonly identidad: ConfirmacionDeIdentidadPort,
    private readonly cuentas: CuentaRepository,
  ) {}

  async execute(input: DesactivarCuentaInput): Promise<void> {
    const cuentaId = UniqueEntityId.desde(input.cuentaId);
    if ((await this.cuentas.buscarPorId(cuentaId)) === null) {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    if (!(await this.identidad.confirmar(input.clave))) {
      throw new ClaveIncorrectaException();
    }
    await this.desactivacion.desactivar(cuentaId);
  }
}
