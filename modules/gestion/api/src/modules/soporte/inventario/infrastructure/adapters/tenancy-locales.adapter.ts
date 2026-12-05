import { Injectable } from '@nestjs/common';
import { SucursalRepository } from '@modules/tenancy/domain/repositories/sucursal.repository';
import { LocalesPort } from '../../application/ports/locales.port';

/**
 * Cumple `LocalesPort` con los locales que administra tenancy. Mismo patrón que
 * `TenancyDatosNegocioAdapter` en ventas: el caso de uso de inventario no sabe
 * que del otro lado hay un módulo de tenancy.
 */
@Injectable()
export class TenancyLocalesAdapter implements LocalesPort {
  constructor(
    private readonly sucursales: SucursalRepository,
  ) {}

  async listarAbiertos(): Promise<string[]> {
    const abiertos = await this.sucursales.listarActivas();
    return abiertos.map((s) => s.id.toString());
  }
}
