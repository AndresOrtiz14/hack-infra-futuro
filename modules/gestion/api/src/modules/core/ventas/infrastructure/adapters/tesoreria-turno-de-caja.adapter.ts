import { Injectable } from '@nestjs/common';
import { CierreCajaRepository } from '@modules/tesoreria/domain/repositories/cierre-caja.repository';
import { EstadoDelTurnoDeCaja, TurnoDeCajaPort } from '../../application/ports/turno-de-caja.port';

/** Cumple `TurnoDeCajaPort` con tesorería: el turno del local activo. */
@Injectable()
export class TesoreriaTurnoDeCajaAdapter implements TurnoDeCajaPort {
  constructor(private readonly cierres: CierreCajaRepository) {}

  async estadoEnElLocal(): Promise<EstadoDelTurnoDeCaja> {
    if ((await this.cierres.buscarAbiertoPorLocal()) !== null) return 'abierto';
    return (await this.cierres.huboTurnoEnElLocal()) ? 'cerrado' : 'sin-caja';
  }
}
