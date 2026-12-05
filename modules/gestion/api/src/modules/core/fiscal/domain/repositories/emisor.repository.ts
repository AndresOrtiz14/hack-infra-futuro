import { EmisorFiscal } from '../datos-dte-origen';

/**
 * Los datos fiscales del contribuyente que emite, guardados POR TENANT.
 *
 * Antes el emisor era uno solo para toda la instalación (variables de entorno,
 * ver `EmisorEnvAdapter`), lo que hacía imposible el multi-empresa real: dos
 * tenants emitían con el mismo RUT. Este puerto lo mueve a datos del tenant.
 *
 * El tenant NO viaja por parámetro: lo resuelve el adapter desde
 * `TenantContext`, igual que el resto de los repositorios del módulo.
 */
export abstract class EmisorRepository {
  /** Null si el tenant todavía no cargó sus datos fiscales. */
  abstract buscar(): Promise<EmisorFiscal | null>;

  abstract guardar(emisor: EmisorFiscal): Promise<void>;
}
