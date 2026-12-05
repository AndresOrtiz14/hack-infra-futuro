import { EmisorFiscal } from './datos-dte-origen';

/**
 * QUÉ LE FALTA A UN NEGOCIO PARA EMITIR, en reglas que no dependen de dónde se
 * lean los datos. Las usa `GET /fiscal/preparacion` y las usa tenancy antes de
 * encender la emisión: tienen que decir lo mismo, así que viven en un solo lugar.
 */

/** El certificado con que se firma: no hay, ya no sirve, o sirve. */
export type EstadoCertificado = 'falta' | 'vencido' | 'vigente';

/** En el orden en que se hace: el emisor, el certificado y los folios (pedirlos exige el certificado). */
export type FaltanteParaEmitir = 'emisor' | 'certificado' | 'folios';

/**
 * Todos los datos que viajan en cada documento, con algo adentro.
 *
 * El guardado ya los exige (`GuardarEmisorUseCase`), pero la fila puede venir
 * de antes de esa validación, y un emisor a medias hace que el SII rechace el
 * sobre entero, mucho después de vender.
 */
export function emisorEstaCompleto(emisor: EmisorFiscal | null, enProduccion = false): boolean {
  if (emisor === null) {
    return false;
  }
  if (enProduccion && resolucionEsDePrueba(emisor)) {
    return false;
  }
  const textos = [emisor.rut, emisor.razonSocial, emisor.giro, emisor.direccionOrigen, emisor.comunaOrigen, emisor.fechaResolucion];
  return (
    textos.every((texto) => (texto ?? '').trim() !== '') &&
    actividadesEconomicasCaben(emisor.actividadEconomica) &&
    Number.isInteger(emisor.numeroResolucion) &&
    emisor.numeroResolucion >= 0
  );
}

/** Cuántos códigos de actividad económica (`Acteco`) caben en un documento. */
export const MAXIMO_DE_ACTIVIDADES_ECONOMICAS = 4;
/** El código más largo que acepta el SII: 6 cifras. */
export const MAYOR_CODIGO_DE_ACTIVIDAD = 999_999;

/**
 * LAS ACTIVIDADES ECONÓMICAS COMO LAS ACEPTA EL SII (01-12-2026): de 1 a 4
 * códigos, cada uno de 1 a 6 cifras. Van en `Acteco` de cada factura, nota y
 * guía (la boleta no las lleva), y con un quinto código o uno de 7 cifras el
 * SII rechaza TODOS esos documentos. El guardado ya lo exige; esto ataja a los
 * emisores que quedaron guardados antes.
 */
export function actividadesEconomicasCaben(codigos: readonly number[]): boolean {
  return (
    codigos.length > 0 &&
    codigos.length <= MAXIMO_DE_ACTIVIDADES_ECONOMICAS &&
    codigos.every((codigo) => Number.isInteger(codigo) && codigo > 0 && codigo <= MAYOR_CODIGO_DE_ACTIVIDAD)
  );
}

/**
 * LA RESOLUCIÓN EN CERO ES LA DE PRUEBAS.
 *
 * En certificación el SII usa número 0 (y acá la fecha '0' por convención), y
 * así hay que dejarlo. Emitiendo de verdad, el número y la fecha son los de la
 * carta de autorización: con 0 el SII rechaza cada documento, y antes eso
 * pasaba como "datos fiscales listos".
 */
export function resolucionEsDePrueba(emisor: Pick<EmisorFiscal, 'fechaResolucion' | 'numeroResolucion'>): boolean {
  return (emisor.fechaResolucion ?? '').trim() === '0' || emisor.numeroResolucion === 0;
}

/**
 * VENCIDO PESA MÁS QUE SIN ARCHIVO: si ya no sirve, lo que hay que hacer es
 * renovarlo, tenga o no el archivo guardado.
 *
 * Sin el archivo en la bóveda (`tieneFirma: false`) no se puede firmar nada, así
 * que para emitir es lo mismo que no tener certificado.
 */
export function estadoDelCertificado(
  certificado: { diasParaVencer: number; tieneFirma: boolean } | null,
): EstadoCertificado {
  if (certificado === null) {
    return 'falta';
  }
  if (certificado.diasParaVencer <= 0) {
    return 'vencido';
  }
  return certificado.tieneFirma ? 'vigente' : 'falta';
}

/** Lo que falta, en el orden en que se hace. Vacío = listo para emitir. */
export function faltantesParaEmitir(estado: {
  emisorCompleto: boolean;
  certificado: EstadoCertificado;
  folios: Record<number, number>;
}): FaltanteParaEmitir[] {
  const faltantes: FaltanteParaEmitir[] = [];
  if (!estado.emisorCompleto) faltantes.push('emisor');
  if (estado.certificado !== 'vigente') faltantes.push('certificado');
  if (!Object.values(estado.folios).some((disponibles) => disponibles > 0)) faltantes.push('folios');
  return faltantes;
}
