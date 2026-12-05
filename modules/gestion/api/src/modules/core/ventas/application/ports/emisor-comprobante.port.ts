/**
 * Los datos del negocio que van en la cabecera del comprobante impreso. Es un
 * puerto y no una llamada directa a `fiscal` por la misma razón que
 * `ConsultaFiscalReceptorPort`: ventas no depende de fiscal, depende de un
 * contrato que fiscal cumple (ver `FiscalEmisorComprobanteAdapter`).
 */
export interface DatosEmisorComprobanteDto {
  razonSocial: string;
  rut: string;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
}

export abstract class EmisorComprobantePort {
  /** `null` si el tenant todavía no cargó sus datos fiscales. */
  abstract consultar(): Promise<DatosEmisorComprobanteDto | null>;
}
