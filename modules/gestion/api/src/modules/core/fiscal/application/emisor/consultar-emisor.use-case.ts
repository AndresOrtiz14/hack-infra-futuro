import { EmisorFiscal } from '../../domain/datos-dte-origen';
import { EmisorRepository } from '../../domain/repositories/emisor.repository';

/**
 * Los datos fiscales propios del tenant, o `null` si todavía no los cargó.
 *
 * Devuelve null en vez de caer al emisor de variables de entorno a propósito:
 * la pantalla de configuración tiene que poder distinguir "no cargué nada" de
 * "cargué estos datos". El fallback al env vive en `EmisorTenantAdapter`, que
 * es el camino de EMISIÓN, no el de lectura.
 */
export class ConsultarEmisorUseCase {
  constructor(private readonly emisores: EmisorRepository) {}

  execute(): Promise<EmisorFiscal | null> {
    return this.emisores.buscar();
  }
}
