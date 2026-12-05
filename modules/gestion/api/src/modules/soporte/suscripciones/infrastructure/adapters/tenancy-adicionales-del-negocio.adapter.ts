import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Tenant } from '@modules/tenancy/domain/entities/tenant.entity';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import { adicionalesValidos } from '@modules/tenancy/domain/value-objects/adicionales';
import { AdicionalesInvalidosException, TenantNoEncontradoException } from '@modules/tenancy/tenancy.exceptions';
import {
  AdicionalesDelNegocioPort,
  CantidadesDeAdicionales,
  EstadoDeAdicionales,
} from '../../application/ports/adicionales-del-negocio.port';

/** Cumple `AdicionalesDelNegocioPort` con el `Tenant`, escribiendo con su fila tomada. */
@Injectable()
export class TenancyAdicionalesDelNegocioAdapter extends AdicionalesDelNegocioPort {
  constructor(private readonly tenants: TenantRepository) {
    super();
  }

  async consultar(negocioId: string, ahora: Date): Promise<EstadoDeAdicionales | null> {
    const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(negocioId));
    if (tenant === null) {
      return null;
    }
    const baja = tenant.bajaDeAdicionalesPendienteEl(ahora);
    return {
      vigentes: tenant.adicionalesEl(ahora),
      proximos: baja?.proximos ?? null,
      bajanEl: baja?.bajanEl ?? null,
      enPrueba: tenant.estaEnPrueba(),
    };
  }

  exigirValidos(cantidades: CantidadesDeAdicionales): void {
    if (!adicionalesValidos(cantidades)) {
      throw new AdicionalesInvalidosException();
    }
  }

  async dejar(negocioId: string, cantidades: CantidadesDeAdicionales): Promise<void> {
    await this.modificar(negocioId, (tenant) => tenant.definirAdicionales(cantidades));
  }

  async programarBaja(
    negocioId: string,
    proximos: CantidadesDeAdicionales,
    bajanEl: Date,
    ahora: Date,
  ): Promise<void> {
    await this.modificar(negocioId, (tenant) => tenant.programarBajaDeAdicionales(proximos, bajanEl, ahora));
  }

  private async modificar(negocioId: string, cambio: (tenant: Tenant) => void): Promise<void> {
    const resultado = await this.tenants.modificarPlanConBloqueo(UniqueEntityId.desde(negocioId), (tenant) => {
      cambio(tenant);
      return true;
    });
    if (resultado === null) {
      throw new TenantNoEncontradoException(negocioId);
    }
  }
}
