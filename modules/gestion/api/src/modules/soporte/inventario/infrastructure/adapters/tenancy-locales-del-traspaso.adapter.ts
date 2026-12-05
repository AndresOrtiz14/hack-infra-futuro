import { Injectable } from '@nestjs/common';
import { SucursalRepository } from '@modules/tenancy/domain/repositories/sucursal.repository';
import { LocalesDelTraspasoPort } from '../../application/ports/locales-del-traspaso.port';
import { LocalDelTraspaso } from '../../domain/events/traspaso.events';

/** Cumple `LocalesDelTraspasoPort` con los locales que administra tenancy. */
@Injectable()
export class TenancyLocalesDelTraspasoAdapter implements LocalesDelTraspasoPort {
  constructor(private readonly sucursales: SucursalRepository) {}

  async abiertos(): Promise<LocalDelTraspaso[]> {
    const abiertos = await this.sucursales.listarActivas();
    return abiertos.map((s) => ({
      sucursalId: s.id.toString(),
      nombre: s.nombre,
      direccion: s.direccion,
      comuna: s.comuna,
    }));
  }
}
