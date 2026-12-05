import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { ConfirmacionDeIdentidadPort } from '../ports/confirmacion-de-identidad.port';
import {
  ClaveIncorrectaException,
  CuentaNoEncontradaException,
  CuentaNoEsCajaException,
} from '../../tesoreria.exceptions';

export interface ElegirCuentaPrincipalInput {
  cuentaId: string;
  /** La clave de un ADMIN activo, tipeada de nuevo (autorización de supervisor). */
  clave: string;
}

/**
 * Marca una caja como LA principal: la que el punto de venta elige sola para
 * acreditar los cobros. A lo más una por negocio — marcar esta desmarca la
 * anterior en la misma pasada.
 *
 * Es una decisión de dueño con plata de por medio (redirige a dónde entra
 * cada cobro del mostrador), por eso exige la clave de un ADMIN activa,
 * tipeada de nuevo: el admin usa la suya, y al cajero se la tipea el jefe
 * sobre su misma sesión (autorización de supervisor).
 */
export class ElegirCuentaPrincipalUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly identidad: ConfirmacionDeIdentidadPort,
  ) {}

  async execute(input: ElegirCuentaPrincipalInput): Promise<void> {
    // Primero si la cuenta existe y recién después la clave: al revés, un id
    // inventado contestaba "clave incorrecta" con la clave mala y "no
    // encontrada" con la buena, y eso servía para saber cuándo se acertó.
    const cuenta = await this.cuentas.buscarPorId(UniqueEntityId.desde(input.cuentaId));
    if (cuenta == null || !cuenta.activa) {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    if (!(await this.identidad.confirmar(input.clave))) {
      throw new ClaveIncorrectaException();
    }
    if (cuenta.tipo.codigo !== 'caja') {
      throw new CuentaNoEsCajaException(cuenta.nombre, cuenta.tipo.codigo);
    }

    // La anterior se desmarca primero: si algo falla en el medio, quedar un
    // instante SIN principal es inocuo (el POS cae a "la primera caja");
    // quedar con DOS confundiría a todos los que eligen por la marca.
    const activas = await this.cuentas.listarActivas();
    for (const otra of activas) {
      if (otra.esPrincipal && !otra.id.equals(cuenta.id)) {
        otra.desmarcarPrincipal();
        await this.cuentas.guardar(otra);
      }
    }
    cuenta.marcarPrincipal();
    await this.cuentas.guardar(cuenta);
  }
}
