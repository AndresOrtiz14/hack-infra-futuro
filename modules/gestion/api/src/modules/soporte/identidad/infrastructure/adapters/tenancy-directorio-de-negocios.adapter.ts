import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import {
  DirectorioDeNegociosPort,
  NegocioConocido,
} from '../../application/ports/directorio-de-negocios.port';

/**
 * Cumple `DirectorioDeNegociosPort` con los tenants que administra tenancy.
 *
 * Va de a uno y no en una sola consulta porque la lista es de los negocios
 * donde trabaja UNA persona: son uno, dos, a lo más un puñado. Optimizarlo
 * sería agregarle una consulta al puerto de tenancy para ahorrar milisegundos
 * en la pantalla que menos veces se abre de todo el sistema.
 */
@Injectable()
export class TenancyDirectorioDeNegociosAdapter implements DirectorioDeNegociosPort {
  constructor(private readonly tenants: TenantRepository) {}

  async buscarPorIds(tenantIds: string[]): Promise<NegocioConocido[]> {
    const encontrados = await Promise.all(
      tenantIds.map((id) => this.tenants.buscarPorId(UniqueEntityId.desde(id))),
    );
    return encontrados.flatMap((tenant) =>
      tenant === null
        ? []
        : [
            {
              tenantId: tenant.id.toString(),
              subdominio: tenant.subdominio.valor,
              nombre: tenant.nombre,
            },
          ],
    );
  }
}
