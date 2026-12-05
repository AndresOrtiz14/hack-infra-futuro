import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import { ConfiguracionTenantRepository } from '@modules/tenancy/domain/repositories/configuracion-tenant.repository';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import {
  DatosDelNegocioParaCobrar,
  DatosDelNegocioPort,
} from '../../application/ports/datos-del-negocio.port';

/**
 * Cumple `DatosDelNegocioPort` con lo que saben tenancy e identidad.
 *
 * EL CORREO ES EL DE QUIEN PAGA, y si no tiene, el del negocio. La pasarela
 * manda ahí los comprobantes de cada mes, y el administrador que aprieta
 * "Pagar con tarjeta" es el que tiene la tarjeta en la mano. Cuando ese usuario
 * no tiene correo (el `admin` de un alta sin correo), sirve el de la ficha del
 * negocio.
 */
@Injectable()
export class TenancyDatosDelNegocioAdapter extends DatosDelNegocioPort {
  constructor(
    private readonly tenants: TenantRepository,
    private readonly configuraciones: ConfiguracionTenantRepository,
    private readonly usuarios: UsuarioRepository,
  ) {
    super();
  }

  async buscar(negocioId: string): Promise<DatosDelNegocioParaCobrar | null> {
    const id = UniqueEntityId.desde(negocioId);
    const tenant = await this.tenants.buscarPorId(id);
    if (tenant === null) {
      return null;
    }
    const correo = (await this.correoDeQuienPaga()) ?? (await this.correoDelNegocio(id));
    const hasta = tenant.pagadoHasta;
    const nuncaActivo = tenant.estado.esTrial() || (tenant.estado.esSoloLectura() && hasta === null);
    return {
      nombre: tenant.nombre,
      subdominio: tenant.subdominio.valor,
      correo,
      pagado: hasta === null ? null : { plan: tenant.plan.codigo, hasta },
      prueba: nuncaActivo ? { hasta: tenant.trialHasta } : null,
    };
  }

  /** El usuario de la sesión, buscado dentro del negocio del contexto. */
  private async correoDeQuienPaga(): Promise<string | null> {
    const usuarioId = UsuarioContext.actual();
    if (usuarioId === null) {
      return null;
    }
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(usuarioId));
    return usuario?.email?.valor ?? null;
  }

  private async correoDelNegocio(id: UniqueEntityId): Promise<string | null> {
    const configuracion = await this.configuraciones.buscarPorTenantId(id);
    const correo = configuracion?.datosNegocio.email ?? null;
    return correo === null || correo.trim() === '' ? null : correo;
  }
}
