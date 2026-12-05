import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { SucursalRepository } from '@modules/tenancy/domain/repositories/sucursal.repository';
import { Sucursal } from '@modules/tenancy/domain/entities/sucursal.entity';
import { LocalActivoPort } from '../../domain/ports/local-activo.port';

/** Cumple `LocalActivoPort` con los locales que administra tenancy. */
@Injectable()
export class TenancyLocalActivoAdapter implements LocalActivoPort {
  constructor(
    private readonly sucursales: SucursalRepository,
  ) {}

  async codigoSii(): Promise<string | null> {
    return (await this.local())?.codigoSii ?? null;
  }

  async direccion(): Promise<{ direccion: string; comuna: string } | null> {
    return (await this.local())?.direccionParaDocumentos() ?? null;
  }

  private async local(): Promise<Sucursal | null> {
    const localId = SucursalContext.filtro();
    if (localId === null) {
      return null;
    }
    return this.sucursales.buscarPorId(UniqueEntityId.desde(localId));
  }
}
