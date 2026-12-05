import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { uuidCanonico } from '@shared/domain/uuid-canonico';
import { SucursalRepository } from '@modules/tenancy/domain/repositories/sucursal.repository';
import {
  EstadoDelLocal,
  LocalesDelNegocioPort,
} from '../../application/ports/locales-del-negocio.port';

/**
 * Cumple `LocalesDelNegocioPort` con los locales que administra tenancy.
 *
 * El repositorio de tenancy ya filtra por el negocio de la sesión, así que un
 * local de otro negocio simplemente no aparece: es `no-existe`, igual que uno
 * que nunca existió.
 */
@Injectable()
export class TenancyLocalesDelNegocioAdapter implements LocalesDelNegocioPort {
  constructor(private readonly sucursales: SucursalRepository) {}

  async estado(sucursalId: string): Promise<EstadoDelLocal> {
    // Lo que no es un uuid no es ningún local. Sin esto llegaba a la base y
    // reventaba con un error de formato en vez de la respuesta de siempre.
    const id = uuidCanonico(sucursalId);
    if (id === null) return 'no-existe';
    const sucursal = await this.sucursales.buscarPorId(UniqueEntityId.desde(id));
    if (sucursal === null) return 'no-existe';
    return sucursal.activa ? 'abierto' : 'cerrado';
  }

  cuantosAbiertos(): Promise<number> {
    return this.sucursales.contarActivas();
  }
}
