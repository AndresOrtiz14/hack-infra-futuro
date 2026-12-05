import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { DesactivacionDeCuentaPort } from '../ports/desactivacion-de-cuenta.port';
import { ConfirmacionDeIdentidadPort } from '../ports/confirmacion-de-identidad.port';
import { ClaveIncorrectaException, CuentaNoEncontradaException } from '../../tesoreria.exceptions';

export interface EliminarCuentaInput {
  cuentaId: string;
  /** La clave de un ADMIN activo, tipeada de nuevo (autorización de supervisor). */
  clave: string;
}

/**
 * Elimina una cuenta de la operación diaria. Es una DESACTIVACIÓN, no un
 * borrado: el kardex y los cierres de esa cuenta son historia contable y no se
 * tocan — borrar la caja de marzo dejaría inexplicables las ventas de marzo.
 * Para el que trabaja, desaparece de todos lados.
 *
 * Se pide la clave de un ADMIN tipeada de nuevo porque el botón queda a un
 * clic en una sesión abierta: el admin usa la suya, al cajero se la tipea el
 * jefe.
 *
 * Las reglas de fondo (saldo $0, sin turno abierto, no ser destino de ningún
 * medio) las decide `DesactivacionDeCuentaPort` bajo el lock de la fila, igual
 * que en `DesactivarCuentaUseCase`: la clave no compra saltarse ninguna.
 */
export class EliminarCuentaUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly identidad: ConfirmacionDeIdentidadPort,
    private readonly desactivacion: DesactivacionDeCuentaPort,
  ) {}

  async execute(input: EliminarCuentaInput): Promise<void> {
    // Una cuenta ya eliminada responde "no encontrada" (para el que trabaja no
    // existe). Es solo la cara del error: la decisión real la toma el puerto
    // bajo el lock, y para una inactiva es no-op — no hay carrera que pierda plata.
    //
    // Va ANTES de la clave: al revés, un id inventado contestaba "clave
    // incorrecta" con la clave mala y "no encontrada" con la buena, y eso
    // servía para saber cuándo se acertó.
    const cuenta = await this.cuentas.buscarPorId(UniqueEntityId.desde(input.cuentaId));
    if (cuenta == null || !cuenta.activa) {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    if (!(await this.identidad.confirmar(input.clave))) {
      throw new ClaveIncorrectaException();
    }
    await this.desactivacion.desactivar(cuenta.id);
  }
}
