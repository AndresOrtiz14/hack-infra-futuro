import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import { Subdominio } from '@modules/tenancy/domain/value-objects/subdominio.vo';
import { NegocioDeLaCasillaPort } from '../../application/ports/negocio-de-la-casilla.port';

/** El dominio de la casilla. Una variable para poder probarla con otro sin tocar código. */
export function dominioDeLaCasilla(): string {
  return (process.env.CASILLA_DOMINIO ?? 'facturas.higestio.com').trim().toLowerCase();
}

/**
 * Cumple `NegocioDeLaCasillaPort` con el subdominio de cada negocio: la parte
 * de la dirección antes de la arroba. Lo que va después de un "+" se ignora,
 * para que `negocio+contador@…` también llegue.
 */
@Injectable()
export class NegocioDeLaCasillaAdapter implements NegocioDeLaCasillaPort {
  constructor(private readonly tenants: TenantRepository) {}

  async porDireccion(direccion: string): Promise<string | null> {
    const [local, dominio] = direccion.trim().toLowerCase().split('@');
    if (!local || dominio !== dominioDeLaCasilla()) return null;
    let subdominio: Subdominio;
    try {
      subdominio = Subdominio.crear(local.split('+')[0]);
    } catch {
      return null;
    }
    const negocio = await this.tenants.buscarPorSubdominio(subdominio);
    return negocio?.id.toString() ?? null;
  }

  async direccionDelNegocio(): Promise<string | null> {
    const negocio = await this.tenants.buscarPorId(UniqueEntityId.desde(TenantContext.currentTenantId()));
    return negocio === null ? null : `${negocio.subdominio.valor}@${dominioDeLaCasilla()}`;
  }
}
