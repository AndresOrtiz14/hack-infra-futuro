import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConsultarConfiguracionUseCase } from '@modules/tenancy/application/configuracion/consultar-configuracion.use-case';
import { TopeDeDescuentoPort } from '../../application/mostrador/tope-de-descuento';

/**
 * Cumple `TopeDeDescuentoPort` con la configuración del negocio. Sin
 * configuración guardada no hay tope, igual que en la pantalla (que sin
 * configuración tampoco pide la clave): si el servidor exigiera uno que la
 * pantalla no conoce, el cajero chocaría sin poder pedir la autorización.
 */
@Injectable()
export class TenancyTopeDeDescuentoAdapter implements TopeDeDescuentoPort {
  constructor(private readonly consultarConfiguracion: ConsultarConfiguracionUseCase) {}

  async tope(): Promise<number | null> {
    const config = await this.consultarConfiguracion.execute({ tenantId: TenantContext.currentTenantId() });
    if (config === null || config === undefined) return null;
    return config.topeDescuentoManual;
  }
}
