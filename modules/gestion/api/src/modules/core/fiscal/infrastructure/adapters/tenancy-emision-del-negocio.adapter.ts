import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConfiguracionTenantRepository } from '@modules/tenancy/domain/repositories/configuracion-tenant.repository';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';

/**
 * Lo pregunta donde ya vivía la respuesta: el módulo `fiscal` de la
 * configuración del negocio, que es el mismo que decide si le aparecen las
 * pantallas de folios y certificado.
 *
 * Así el interruptor es UNO SOLO para el cliente: enciende "documentos
 * electrónicos" en Configuración y con eso ve las pantallas y emite. Tener una
 * cosa encendida y la otra no sería la peor versión: pantallas que prometen
 * algo que después no pasa.
 */
@Injectable()
export class TenancyEmisionDelNegocioAdapter extends EmisionDelNegocioPort {
  constructor(
    private readonly configuraciones: ConfiguracionTenantRepository,
  ) {
    super();
  }

  async estaEncendida(): Promise<boolean> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(TenantContext.currentTenantId()),
    );
    return configuracion?.tieneModulo('fiscal') ?? false;
  }
}
