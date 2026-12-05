import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConfiguracionTenantRepository } from '@modules/tenancy/domain/repositories/configuracion-tenant.repository';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { DuenoDelNegocio, DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';

/** Lee al dueño donde ya vive: el correo en la ficha del negocio, el nombre y la dirección en el tenant. */
@Injectable()
export class TenancyDuenoDelNegocioAdapter extends DuenoDelNegocioPort {
  constructor(
    private readonly configuraciones: ConfiguracionTenantRepository,
    private readonly tenants: TenantRepository,
    private readonly usuarios: UsuarioRepository,
  ) {
    super();
  }

  /** Los usuarios se leen dentro del negocio del contexto, igual que `buscar()`. */
  async administradoresActivos(): Promise<string[]> {
    const usuarios = await this.usuarios.listar();
    return usuarios.filter((u) => u.esAdmin && u.activo).map((u) => u.id.toString());
  }

  async buscar(): Promise<DuenoDelNegocio | null> {
    const id = UniqueEntityId.desde(TenantContext.currentTenantId());
    const correo = (await this.configuraciones.buscarPorTenantId(id))?.datosNegocio.email ?? null;
    const tenant = await this.tenants.buscarPorId(id);
    if (!correo || tenant === null) {
      return null;
    }
    return { correo, nombreNegocio: tenant.nombre, subdominio: tenant.subdominio.valor };
  }
}
