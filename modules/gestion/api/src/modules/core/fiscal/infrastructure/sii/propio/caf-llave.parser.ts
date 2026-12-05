import * as forge from 'node-forge';
import { ArchivoCafNoReconocidoException } from '../../../fiscal.exceptions';

/**
 * LO QUE EL SII MANDA ADENTRO DEL CAF, ADEMÁS DE LOS NÚMEROS.
 *
 * Un CAF no es una lista de folios: es un archivo firmado por el SII que trae
 * TRES cosas, y hasta ahora solo usábamos la primera.
 *
 *  1. El rango de folios y a qué RUT se los dio. Eso ya lo lee `caf-xml.parser`.
 *  2. Una LLAVE PRIVADA RSA, que es con la que se firma el timbre de cada
 *     documento que use un folio de ese rango. No es el certificado digital del
 *     contribuyente: es otra llave, de otra fuente, que el SII genera y entrega
 *     junto con los folios.
 *  3. El nodo `<CAF>` completo, que hay que copiar TAL CUAL dentro del timbre de
 *     cada documento, porque va firmado por el SII y es lo que prueba que esos
 *     folios son de verdad.
 *
 * Mientras el timbrado lo hacía el proveedor, las dos últimas no nos hacían
 * falta: le mandábamos el archivo entero y él se arreglaba. Para timbrar
 * nosotros hay que sacarlas.
 *
 * NADA DE LO QUE SALE DE ACÁ SE REGISTRA EN NINGÚN LOG. La llave privada firma
 * documentos tributarios a nombre del contribuyente: quien la tenga puede
 * timbrar folios suyos. Por eso las excepciones de este archivo dicen QUÉ
 * etiqueta faltaba y nunca qué contenía.
 */

export interface LlavesDelCaf {
  /**
   * La llave privada RSA en PEM, con la que se firma el `<DD>` del timbre.
   *
   * El SII las emite de 512 bits, que hoy sería poco para cualquier otra cosa.
   * Acá no se elige: el timbre tiene que validar contra la llave pública que el
   * propio SII publicó dentro del CAF.
   */
  privadaPem: string;

  /**
   * El nodo `<CAF>` entero, byte por byte como vino del SII.
   *
   * Va copiado dentro del timbre SIN TOCAR: viene firmado por el SII, así que
   * cualquier cambio, aunque sea un espacio, invalida esa firma y el documento
   * se cae. Por eso se extrae como texto crudo y no se reconstruye desde datos
   * parseados.
   */
  nodoCafXml: string;
}

/** Del `<RSASK>` del archivo, con los espacios que le mete el XML alrededor. */
const RE_LLAVE_PRIVADA = /<RSASK>([\s\S]*?)<\/RSASK>/;

/** El nodo completo, con su etiqueta de apertura y sus atributos. */
const RE_NODO_CAF = /<CAF\b[^>]*>[\s\S]*?<\/CAF>/;

export function extraerLlavesDelCaf(xml: string): LlavesDelCaf {
  const llaveMatch = xml.match(RE_LLAVE_PRIVADA);
  const nodoMatch = xml.match(RE_NODO_CAF);

  if (!llaveMatch || !nodoMatch) {
    const faltan = [!llaveMatch && '<RSASK>', !nodoMatch && '<CAF>'].filter(Boolean).join(' y ');
    throw new ArchivoCafNoReconocidoException(
      `no se encontró ${faltan}, que es lo que permite timbrar los documentos`,
    );
  }

  const privadaPem = llaveMatch[1].trim();

  // Se comprueba ACÁ y no al firmar. Una llave que no se puede cargar
  // descubierta en el mostrador significa una venta cobrada que no se puede
  // timbrar, con el cliente esperando su boleta. Descubierta al cargar el
  // archivo, significa volver a bajarlo del SII con calma.
  try {
    forge.pki.privateKeyFromPem(privadaPem);
  } catch {
    // El error de forge NO se propaga: suele traer un pedazo del contenido que
    // no pudo leer, y ese contenido es la llave.
    throw new ArchivoCafNoReconocidoException(
      'la llave privada del archivo no se pudo leer, así que con estos folios no se podría timbrar',
    );
  }

  return { privadaPem, nodoCafXml: nodoMatch[0] };
}
