import { Injectable } from '@nestjs/common';
import { GastoYaContadoQuery } from '@modules/tesoreria/infrastructure/persistence/typeorm/gasto-ya-contado.query';
import { CierreDelGastoPort } from '../../application/ports/cierre-del-gasto.port';

/** Cumple `CierreDelGastoPort` preguntándole a tesorería, que es la dueña de los cierres. */
@Injectable()
export class TesoreriaCierreDelGastoAdapter implements CierreDelGastoPort {
  constructor(private readonly gastos: GastoYaContadoQuery) {}

  yaSeContoEnUnCierre(gastoId: string): Promise<boolean> {
    return this.gastos.yaSeContoEnUnCierre(gastoId);
  }
}
