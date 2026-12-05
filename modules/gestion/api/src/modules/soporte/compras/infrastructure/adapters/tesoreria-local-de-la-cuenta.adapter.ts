import { Injectable } from '@nestjs/common';
import { LocalDeLaCuentaQuery } from '@modules/tesoreria/infrastructure/persistence/typeorm/local-de-la-cuenta.query';
import { LocalDeLaCuentaPort } from '../../application/ports/local-de-la-cuenta.port';

/** Cumple `LocalDeLaCuentaPort` preguntándole a tesorería, que es la dueña de las cuentas. */
@Injectable()
export class TesoreriaLocalDeLaCuentaAdapter implements LocalDeLaCuentaPort {
  constructor(private readonly cuentas: LocalDeLaCuentaQuery) {}

  localDe(cuentaId: string): Promise<{ sucursalId: string | null } | null> {
    return this.cuentas.localDe(cuentaId);
  }
}
