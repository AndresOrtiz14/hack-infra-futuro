import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Tenant } from '../../../domain/entities/tenant.entity';
import { Subdominio } from '../../../domain/value-objects/subdominio.vo';
import { TenantRepository } from '../../../domain/repositories/tenant.repository';

/**
 * Implementación en memoria de `TenantRepository`. `existeSubdominio` sostiene
 * la unicidad del subdominio; `buscarConVencimientoAntesDe` alimenta el cron que
 * vence las pruebas y lo pagado (EVENT-STORMING VencerTrial).
 */
export class InMemoryTenantRepository extends InMemoryRepository<Tenant> implements TenantRepository {
  async buscarPorSubdominio(subdominio: Subdominio): Promise<Tenant | null> {
    return this.todos().find((t) => t.subdominio.valor === subdominio.valor) ?? null;
  }

  async existeSubdominio(subdominio: Subdominio): Promise<boolean> {
    return (await this.buscarPorSubdominio(subdominio)) != null;
  }

  async buscarConVencimientoAntesDe(limite: Date, opciones: { tambienEnConsulta?: boolean } = {}): Promise<Tenant[]> {
    const enConsulta = (t: Tenant) => opciones.tambienEnConsulta === true && t.estado.esSoloLectura();
    return this.todos().filter((t) => {
      const fecha = t.estado.esTrial() ? t.trialHasta : t.estado.esActivo() || enConsulta(t) ? t.pagadoHasta : null;
      return fecha !== null && fecha.getTime() <= limite.getTime();
    });
  }

  async modificarPlanConBloqueo(
    id: UniqueEntityId,
    cambio: (tenant: Tenant) => boolean,
  ): Promise<{ tenant: Tenant; cambiado: boolean } | null> {
    const tenant = await this.buscarPorId(id);
    if (tenant === null) return null;
    const cambiado = cambio(tenant);
    if (cambiado) await this.guardar(tenant);
    return { tenant, cambiado };
  }
}
