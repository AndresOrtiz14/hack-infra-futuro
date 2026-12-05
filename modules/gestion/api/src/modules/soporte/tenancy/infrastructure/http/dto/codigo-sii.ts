/**
 * El código de sucursal del SII (`CdgSIISucur`): un entero positivo de hasta 9
 * cifras, o vacío si el local no tiene. Es la misma regla que
 * `Sucursal.validarCodigoSii`, acá para responder antes de tocar nada.
 */
export const CODIGO_SII = /^\s*(?:(?=0*[1-9])\d{1,9})?\s*$/;

export const MENSAJE_CODIGO_SII =
  'El código de sucursal del SII son solo números, de 1 a 9 cifras y distinto de 0, como aparece en el sitio del SII para ese local. Si el local no tiene código, déjalo vacío.';
