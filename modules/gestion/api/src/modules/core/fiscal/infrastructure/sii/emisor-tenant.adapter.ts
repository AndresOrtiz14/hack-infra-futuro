import { Injectable, Logger } from '@nestjs/common';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { EmisorFiscal } from '../../domain/datos-dte-origen';
import { EmisorRepository } from '../../domain/repositories/emisor.repository';
import { EmisorNoConfiguradoException } from '../../fiscal.exceptions';

/**
 * Resuelve el emisor del TENANT ACTIVO (§9.2: multi-empresa real). Reemplaza a
 * `EmisorEnvAdapter`, que devolvía un único emisor para toda la instalación.
 *
 * **EN PRODUCCIÓN NO HAY FALLBACK, y es a propósito.** Si el negocio no cargó
 * sus datos fiscales, esto FALLA. La alternativa era usar el emisor de las
 * variables de entorno, y en un SaaS con varios clientes eso significa emitir
 * documentos con el RUT de OTRO contribuyente: un problema fiscal grave, y
 * silencioso, porque el documento sale igual.
 *
 * Fuera de producción el fallback sigue, porque hace andar la demo local y los
 * tests de una instalación de un solo contribuyente.
 *
 * La firma del puerto no cambia: el tenant sale de `TenantContext` dentro del
 * repositorio, igual que en el resto del módulo.
 */
@Injectable()
export class EmisorTenantAdapter implements DatosEmisorPort {
  private readonly logger = new Logger(EmisorTenantAdapter.name);

  constructor(
    private readonly emisores: EmisorRepository,
    private readonly fallback: DatosEmisorPort,
  ) {}

  async obtenerEmisor(): Promise<EmisorFiscal> {
    const propio = await this.emisores.buscar();
    if (propio) return propio;

    if (process.env.NODE_ENV === 'production') {
      this.logger.error(
        'El negocio no tiene datos fiscales cargados y se intentó emitir. No se usa ningún ' +
          'emisor de respaldo: el documento saldría a nombre de otro contribuyente.',
      );
      throw new EmisorNoConfiguradoException();
    }

    this.logger.warn(
      'El tenant no tiene datos fiscales cargados; se usa el emisor de variables de entorno. ' +
        'Cargalos en Configuración para poder emitir con su propio RUT.',
    );
    return this.fallback.obtenerEmisor();
  }
}
