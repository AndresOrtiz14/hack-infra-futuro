import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { SucursalRepository } from '@modules/tenancy/domain/repositories/sucursal.repository';
import { LocalesDelNegocioPort } from '../../application/ports/locales-del-negocio.port';

/** Los locales, leídos de tenancy. El repositorio ya filtra por el negocio de la request. */
@Injectable()
export class TenancyLocalesDelNegocioAdapter implements LocalesDelNegocioPort {
  constructor(private readonly sucursales: SucursalRepository) {}

  async existeAbierto(sucursalId: string): Promise<boolean> {
    const sucursal = await this.sucursales.buscarPorId(UniqueEntityId.desde(sucursalId));
    return sucursal !== null && sucursal.activa;
  }
}
