/**
 * Los datos del LOCAL que van en el comprobante impreso: nombre de fantasía,
 * dirección, teléfono y mensaje de pie, más el logo.
 *
 * Aparte de `EmisorComprobantePort` a propósito: ese trae los datos FISCALES,
 * que solo tiene quien emite al SII. Estos los necesita cualquier comercio, y
 * sin ellos el papel salía con el nombre de la empresa y nada más — el cliente
 * que quería cambiar algo no sabía a qué local volver ni a qué número llamar.
 *
 * Es un puerto y no una llamada directa a `tenancy` por la misma razón de
 * siempre: ventas no depende de tenancy, depende de un contrato.
 */
export interface DatosNegocioComprobanteDto {
  nombreFantasia: string | null;
  direccion: string | null;
  telefono: string | null;
  mensajePie: string | null;
}

export abstract class DatosNegocioPort {
  /** Todos los campos en `null` si el tenant todavía no los cargó. */
  abstract consultar(): Promise<DatosNegocioComprobanteDto>;
}
