import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConfiguracionTenantRepository } from '@modules/tenancy/domain/repositories/configuracion-tenant.repository';
import { ConfirmarRutConElSiiUseCase } from '@modules/tenancy/application/configuracion/confirmar-rut-con-el-sii.use-case';
import {
  IdentidadDelNegocioPort,
  ResultadoDeLaConfirmacion,
} from '../../domain/ports/identidad-del-negocio.port';

/**
 * Conecta el archivo de folios con la ficha del negocio: cuando el comerciante
 * sube un CAF, el RUT que el SII escribió adentro confirma (o desmiente) el RUT
 * que él cargó en Configuración.
 */
@Injectable()
export class IdentidadTenancyAdapter extends IdentidadDelNegocioPort {
  constructor(
    private readonly confirmar: ConfirmarRutConElSiiUseCase,
    private readonly configuraciones: ConfiguracionTenantRepository,
  ) {
    super();
  }

  override async rutDelNegocio(): Promise<string | null> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(TenantContext.currentTenantId()),
    );
    return configuracion?.datosNegocio.rut ?? null;
  }

  async confirmarConCaf(
    rutEmisor: string,
    razonSocial: string | null,
  ): Promise<ResultadoDeLaConfirmacion> {
    return this.confirmar.execute({
      tenantId: TenantContext.currentTenantId(),
      cuando: new Date(),
      origen: 'caf',
      rutDelDocumento: rutEmisor,
      razonSocialSii: razonSocial,
    });
  }

  async confirmarConCertificado(
    rutTitular: string,
    nombreTitular: string | null,
  ): Promise<ResultadoDeLaConfirmacion> {
    return this.confirmar.execute({
      tenantId: TenantContext.currentTenantId(),
      cuando: new Date(),
      origen: 'certificado',
      rutDelDocumento: rutTitular,
      // El nombre del certificado NO es la razón social del SII: lo escribió la
      // autoridad certificadora. Sirve para mostrarlo, no para pisar el dato
      // oficial, así que solo se guarda si todavía no hay ninguno.
      razonSocialSii: nombreTitular,
    });
  }
}
