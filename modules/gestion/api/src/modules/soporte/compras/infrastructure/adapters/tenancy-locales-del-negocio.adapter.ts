import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { SucursalRepository } from '@modules/tenancy/domain/repositories/sucursal.repository';
import { LocalesDelNegocioPort } from '../../application/ports/locales-del-negocio.port';

/** Cumple `LocalesDelNegocioPort` con los locales que lleva tenancy (ya filtrados por negocio). */
@Injectable()
export class TenancyLocalesDelNegocioAdapter implements LocalesDelNegocioPort {
  constructor(private readonly sucursales: SucursalRepository) {}

  async estaAbierto(sucursalId: string): Promise<boolean> {
    const activas = await this.sucursales.listarActivas();
    return activas.some((s) => s.id.equals(UniqueEntityId.desde(sucursalId)));
  }
}
