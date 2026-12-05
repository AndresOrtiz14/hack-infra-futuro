/**
 * QUÉ SE LE CONTESTA A UN ENVÍO QUE LLEGÓ.
 *
 * Separado a propósito de quien lee el archivo y de quien arma el XML: esto es
 * la decisión, y es lo único que el SII mira en la etapa de intercambio. Manda
 * documentos buenos y documentos con algo mal, y califica si el receptor los
 * distingue.
 *
 * EL ORDEN IMPORTA. Un archivo dirigido a otro RUT se rechaza entero aunque los
 * documentos de adentro estén perfectos, y uno repetido se rechaza aunque sea
 * idéntico al que ya se aceptó. Contestar "conforme" a cualquiera de los dos es
 * peor que no contestar: queda registrado que se aceptó algo que no era nuestro.
 */
import { DocumentoDelEnvio, EnvioLeido } from './envio-dte.lector';
import { RECEPCION_DEL_DTE, RECEPCION_DEL_ENVIO } from './respuesta-dte-xml.builder';

export interface LoQueSeComprobo {
  /** El RUT del contribuyente que recibe. El envío tiene que venir a su nombre. */
  rutPropio: string;
  /** Si el archivo cumple el esquema del SII. */
  esquemaValido: boolean;
  /** Si la firma del envío verifica. */
  firmaValida: boolean;
  /** Si este mismo envío ya se había recibido antes. */
  yaRecibido: boolean;
  /** Los folios que ya se habían recibido, para marcar el documento repetido. */
  documentosYaRecibidos?: { tipoDte: number; folio: number; rutEmisor: string }[];
}

export interface Dictamen {
  estadoDelEnvio: number;
  documentos: (DocumentoDelEnvio & { estado: number })[];
}

export function dictaminarEnvio(envio: EnvioLeido, comprobado: LoQueSeComprobo): Dictamen {
  return {
    estadoDelEnvio: estadoDelEnvio(envio, comprobado),
    documentos: envio.documentos.map((d) => ({ ...d, estado: estadoDelDte(d, comprobado) })),
  };
}

function estadoDelEnvio(envio: EnvioLeido, c: LoQueSeComprobo): number {
  if (!c.esquemaValido) return RECEPCION_DEL_ENVIO.ERROR_DE_ESQUEMA;
  if (!c.firmaValida) return RECEPCION_DEL_ENVIO.ERROR_DE_FIRMA;
  if (c.yaRecibido) return RECEPCION_DEL_ENVIO.ARCHIVO_REPETIDO;
  // La carátula puede venir sin receptor; entonces manda lo que diga cada
  // documento, que es lo que el SII revisa de verdad.
  const receptor = envio.rutReceptor ?? envio.documentos[0]?.rutReceptor;
  if (receptor !== undefined && !mismoRut(receptor, c.rutPropio)) {
    return RECEPCION_DEL_ENVIO.RUT_RECEPTOR_NO_CORRESPONDE;
  }
  return RECEPCION_DEL_ENVIO.CONFORME;
}

function estadoDelDte(d: DocumentoDelEnvio, c: LoQueSeComprobo): number {
  if (!mismoRut(d.rutReceptor, c.rutPropio)) return RECEPCION_DEL_DTE.ERROR_EN_RUT_RECEPTOR;
  if (!d.rutEmisor) return RECEPCION_DEL_DTE.ERROR_EN_RUT_EMISOR;
  const repetido = (c.documentosYaRecibidos ?? []).some(
    (y) => y.tipoDte === d.tipoDte && y.folio === d.folio && mismoRut(y.rutEmisor, d.rutEmisor),
  );
  if (repetido) return RECEPCION_DEL_DTE.DTE_REPETIDO;
  return RECEPCION_DEL_DTE.RECIBIDO;
}

/** Los RUT del SII vienen sin puntos, pero no siempre con el mismo dígito en mayúscula. */
function mismoRut(uno: string, otro: string): boolean {
  const limpio = (r: string) => r.replace(/\./g, '').trim().toUpperCase();
  return limpio(uno) === limpio(otro);
}
