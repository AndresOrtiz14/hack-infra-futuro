import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CierreCajaRepository } from '@modules/tesoreria/domain/repositories/cierre-caja.repository';
import { CajaDelTurnoPort } from '../../application/ports/caja-del-turno.port';

/**
 * La caja del turno abierto en el local de la sesión, leída de tesorería. Hay a
 * lo más un turno abierto por local (RN-15b), así que no hay que elegir.
 */
@Injectable()
export class TesoreriaCajaDelTurnoAdapter implements CajaDelTurnoPort {
  constructor(private readonly cierres: CierreCajaRepository) {}

  async cajaAbierta(): Promise<string | null> {
    const turno = await this.cierres.buscarAbiertoPorLocal();
    return turno?.cuentaId.toString() ?? null;
  }

  async turnoSigueAbierto(cajaId: string, desde: Date): Promise<boolean> {
    const turno = await this.cierres.buscarAbiertoPorCuenta(UniqueEntityId.desde(cajaId));
    // El abierto de esa caja, y abierto desde antes: si se abrió después, el
    // turno de `desde` ya se cerró y este es otro.
    return turno !== null && turno.fecha.getTime() <= desde.getTime();
  }
}
