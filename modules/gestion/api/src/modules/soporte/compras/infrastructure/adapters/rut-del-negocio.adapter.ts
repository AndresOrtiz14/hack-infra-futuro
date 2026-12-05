import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConsultarConfiguracionUseCase } from '@modules/tenancy/application/configuracion/consultar-configuracion.use-case';
import { RutDelNegocioPort } from '../../application/ports/rut-del-negocio.port';

/** Cumple `RutDelNegocioPort` con el RUT que el negocio declaró en su configuración. */
@Injectable()
export class RutDelNegocioAdapter implements RutDelNegocioPort {
  constructor(private readonly consultarConfiguracion: ConsultarConfiguracionUseCase) {}

  async rut(): Promise<string | null> {
    const config = await this.consultarConfiguracion.execute({
      tenantId: TenantContext.currentTenantId(),
    });
    const rut = config?.rutNegocio?.trim() ?? '';
    return rut === '' ? null : rut;
  }
}
