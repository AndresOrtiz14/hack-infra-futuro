import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConsultarConfiguracionUseCase } from '@modules/tenancy/application/configuracion/consultar-configuracion.use-case';
import { EmisionConElSiiPort } from '../../application/mostrador/comprobante-interno';

/**
 * Cumple `EmisionConElSiiPort` con el módulo `fiscal` de la configuración del
 * negocio: el mismo interruptor que muestra Boleta y Factura en Vender. Sin
 * configuración guardada, no emite (como la pantalla).
 */
@Injectable()
export class TenancyEmisionConElSiiAdapter implements EmisionConElSiiPort {
  constructor(private readonly consultarConfiguracion: ConsultarConfiguracionUseCase) {}

  async estaEncendida(): Promise<boolean> {
    const config = await this.consultarConfiguracion.execute({ tenantId: TenantContext.currentTenantId() });
    return config?.modulosActivos.includes('fiscal') ?? false;
  }
}
