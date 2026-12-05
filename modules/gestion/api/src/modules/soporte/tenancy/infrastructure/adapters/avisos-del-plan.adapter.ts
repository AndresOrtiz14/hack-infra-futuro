import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { AvisosDelPlanPort } from '../../application/ports/avisos-del-plan.port';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';

/**
 * Cumple `AvisosDelPlanPort` con los usuarios de identidad y los datos del
 * negocio.
 *
 * Abre el contexto del negocio a mano: lo llama el barrido diario, que no tiene
 * sesión, y los usuarios se leen dentro del negocio del contexto.
 */
@Injectable()
export class AvisosDelPlanAdapter extends AvisosDelPlanPort {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly configuraciones: ConfiguracionTenantRepository,
  ) {
    super();
  }

  administradoresActivos(tenantId: string): Promise<string[]> {
    return TenantContext.run(tenantId, async () =>
      (await this.usuarios.listar()).filter((u) => u.esAdmin && u.activo).map((u) => u.id.toString()),
    );
  }

  async correoDelDueno(tenantId: string): Promise<string | null> {
    const configuracion = await this.configuraciones.buscarPorTenantId(UniqueEntityId.desde(tenantId));
    const delNegocio = configuracion?.datosNegocio.email ?? null;
    if (delNegocio) return delNegocio;
    return TenantContext.run(tenantId, async () => {
      const conCorreo = (await this.usuarios.listar()).find((u) => u.esAdmin && u.activo && u.email !== null);
      return conCorreo?.email?.valor ?? null;
    });
  }
}
