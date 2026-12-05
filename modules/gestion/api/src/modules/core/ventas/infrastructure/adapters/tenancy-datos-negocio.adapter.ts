import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConsultarConfiguracionUseCase } from '@modules/tenancy/application/configuracion/consultar-configuracion.use-case';
import {
  DatosNegocioComprobanteDto,
  DatosNegocioPort,
} from '../../application/ports/datos-negocio.port';

/**
 * Cumple `DatosNegocioPort` con la configuración que tenancy guarda por tenant.
 * Mismo patrón que `FiscalEmisorComprobanteAdapter`: el caso de uso de ventas no
 * sabe que del otro lado hay un módulo de tenancy.
 */
@Injectable()
export class TenancyDatosNegocioAdapter implements DatosNegocioPort {
  constructor(private readonly consultarConfiguracion: ConsultarConfiguracionUseCase) {}

  async consultar(): Promise<DatosNegocioComprobanteDto> {
    const config = await this.consultarConfiguracion.execute({
      tenantId: TenantContext.currentTenantId(),
    });
    return {
      nombreFantasia: config?.nombreFantasia ?? null,
      direccion: config?.direccionNegocio ?? null,
      telefono: config?.telefonoNegocio ?? null,
      mensajePie: config?.mensajePieTicket ?? null,
    };
  }
}
