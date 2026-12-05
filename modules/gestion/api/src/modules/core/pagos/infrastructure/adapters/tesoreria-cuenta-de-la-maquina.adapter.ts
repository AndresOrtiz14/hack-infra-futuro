import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { AsegurarCuentaPorCobrarDelLocalUseCase } from '@modules/tesoreria/application/cuenta/asegurar-cuenta-por-cobrar-del-local.use-case';
import { CuentaDeLaMaquinaPort } from '../../application/ports/cuenta-de-la-maquina.port';

/**
 * La cuenta de la máquina, pedida a tesorería. Corre DENTRO del local de la
 * máquina, no del que tenga elegido el administrador en la pantalla: la cuenta
 * nace de ese local aunque el dueño la configure mirando el consolidado.
 */
@Injectable()
export class TesoreriaCuentaDeLaMaquinaAdapter implements CuentaDeLaMaquinaPort {
  constructor(private readonly asegurarCuenta: AsegurarCuentaPorCobrarDelLocalUseCase) {}

  async asegurar(params: { clave: string; nombre: string; sucursalId: string }): Promise<string> {
    const negocioId = TenantContext.currentTenantId();
    const { id } = await SucursalContext.runEn(params.sucursalId, () =>
      this.asegurarCuenta.execute({ ...params, negocioId }),
    );
    return id;
  }
}
