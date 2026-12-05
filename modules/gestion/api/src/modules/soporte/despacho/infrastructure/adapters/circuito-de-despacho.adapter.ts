import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConfiguracionTenantRepository } from '@modules/tenancy/domain/repositories/configuracion-tenant.repository';
import { CircuitoDeDespachoPort } from '../../application/ports/circuito-de-despacho.port';

/** Cumple `CircuitoDeDespachoPort` con la configuración del negocio. */
@Injectable()
export class CircuitoDeDespachoAdapter implements CircuitoDeDespachoPort {
  constructor(
    private readonly configuraciones: ConfiguracionTenantRepository,
  ) {}

  async actual(): Promise<'al_entregar' | 'con_guia'> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(TenantContext.currentTenantId()),
    );
    // Sin configuración cargada, el circuito más simple: entregar y facturar en
    // el mismo acto es lo que hace el que recién empieza.
    return configuracion?.circuitoDespacho ?? 'al_entregar';
  }
}
