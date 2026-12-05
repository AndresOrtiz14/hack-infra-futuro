import { autorizacionDelCaf, datoDeLaAutorizacion } from '../../domain/autorizacion-del-caf';

/**
 * EL RUT PARA EL QUE EL SII EMITIÓ UN ARCHIVO DE FOLIOS (`<RE>` dentro de la
 * autorización firmada, `<DA>`), listo para comparar: sin puntos ni espacios,
 * sin ceros adelante y con la K en mayúscula. `null` si no lo trae.
 */
export function rutDelArchivoDeFolios(xml: string): string | null {
  const autorizacion = autorizacionDelCaf(xml);
  const rut = autorizacion === null ? undefined : datoDeLaAutorizacion(autorizacion, 'RE');
  return rut === undefined || rut === '' ? null : rutParaComparar(rut);
}

export function rutParaComparar(rut: string): string {
  return rut.replace(/[.\s]/g, '').toUpperCase().replace(/^0+/, '');
}
