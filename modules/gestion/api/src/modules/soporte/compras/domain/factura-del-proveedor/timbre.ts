import { createPublicKey, verify } from 'node:crypto';
import { DocumentoDelProveedor, elementoCrudo, textoDe } from './documento-del-proveedor';
import { CERTIFICADOS_DEL_SII, IDK_DE_CERTIFICACION } from './llaves-del-sii';

export type EstadoDelTimbre = 'verificado' | 'de_prueba' | 'invalido' | 'sin_timbre';

export interface TimbreRevisado {
  estado: EstadoDelTimbre;
  /** Por qué no está verificado, en palabras del comerciante. Null si lo está. */
  motivo: string | null;
}

/**
 * ¿ESTA FACTURA LA EMITIÓ DE VERDAD ESE PROVEEDOR?
 *
 * La casilla de facturas es una dirección pública: cualquiera puede mandarle un
 * XML con el RUT de un proveedor real, un folio que viene y un monto inventado.
 * Lo que no puede inventar es el TIMBRE, y la cadena se revisa entera, sin
 * conexión y sin pagarle a nadie:
 *
 * 1. EL SII AUTORIZÓ ESOS FOLIOS. El timbre trae el archivo de folios (CAF) que
 *    el SII le entregó al emisor, firmado con la llave del SII. Se verifica esa
 *    firma con la llave pública del SII (`llaves-del-sii.ts`).
 * 2. EL EMISOR TIMBRÓ ESTE DOCUMENTO. El CAF trae la llave pública de los
 *    folios, y con ella se verifica la firma del timbre.
 * 3. EL TIMBRE DICE LO MISMO QUE LA FACTURA: emisor, tipo, folio, receptor y
 *    total, y el folio está dentro del rango autorizado.
 *
 * El SII rechaza toda factura con el timbre malo, así que una factura de verdad
 * siempre pasa. Las tres firmas se calculan sobre el XML "aplanado" (sin
 * espacios entre etiquetas) y en ISO-8859-1, que es como las arma el emisor.
 */
export function revisarTimbre(
  xmlDelDocumento: string,
  documento: DocumentoDelProveedor,
  certificados: Readonly<Record<string, string>> = CERTIFICADOS_DEL_SII,
): TimbreRevisado {
  const ted = elementoCrudo(xmlDelDocumento, 'TED');
  if (ted === undefined) {
    return { estado: 'sin_timbre', motivo: 'La factura no trae el timbre del SII.' };
  }

  try {
    const dd = elementoCrudo(ted, 'DD');
    const caf = dd === undefined ? undefined : elementoCrudo(dd, 'CAF');
    const da = caf === undefined ? undefined : elementoCrudo(caf, 'DA');
    const frmt = textoDe(ted, 'FRMT');
    const frma = caf === undefined ? undefined : textoDe(caf, 'FRMA');
    if (!dd || !da || !frmt || !frma) return invalido('El timbre de la factura está incompleto.');

    const idk = textoDe(da, 'IDK') ?? '';
    const certificado = certificados[idk];
    if (certificado === undefined) return invalido('El timbre dice venir de una llave del SII que no existe.');

    if (!firmaValida(da, frma, createPublicKey(certificado))) {
      return invalido('Los folios de esta factura no los autorizó el SII: puede ser una factura falsa.');
    }

    const modulo = textoDe(da, 'M');
    const exponente = textoDe(da, 'E');
    if (!modulo || !exponente) return invalido('El timbre de la factura está incompleto.');
    const llaveDeLosFolios = createPublicKey({
      key: { kty: 'RSA', n: base64Url(modulo), e: base64Url(exponente) },
      format: 'jwk',
    });
    if (!firmaValida(dd, frmt, llaveDeLosFolios)) {
      return invalido('El timbre no corresponde a esta factura: alguien la modificó o la inventó.');
    }

    const distinto = loQueNoCalza(dd, da, documento);
    if (distinto !== null) {
      return invalido(`El timbre dice otra cosa que la factura (${distinto}): puede ser una factura falsa.`);
    }

    if (idk === IDK_DE_CERTIFICACION) {
      return { estado: 'de_prueba', motivo: 'Es un documento de prueba del SII (certificación), no una factura real.' };
    }
    return { estado: 'verificado', motivo: null };
  } catch {
    return invalido('No se pudo leer el timbre de la factura.');
  }
}

function loQueNoCalza(dd: string, da: string, documento: DocumentoDelProveedor): string | null {
  const folio = Number(textoDe(dd, 'F'));
  if (!mismoRut(textoDe(dd, 'RE'), documento.emisor.rut)) return 'el RUT del emisor';
  if (Number(textoDe(dd, 'TD')) !== documento.tipoDte) return 'el tipo de documento';
  if (folio !== documento.folio) return 'el folio';
  if (!mismoRut(textoDe(dd, 'RR'), documento.receptor.rut)) return 'el RUT del receptor';
  if (Number(textoDe(dd, 'MNT')) !== documento.totales.total) return 'el total';
  if (!mismoRut(textoDe(da, 'RE'), documento.emisor.rut)) return 'el emisor de los folios';
  if (Number(textoDe(da, 'TD')) !== documento.tipoDte) return 'el tipo de los folios';
  const desde = Number(textoDe(da, 'D'));
  const hasta = Number(textoDe(da, 'H'));
  if (!(folio >= desde && folio <= hasta)) return 'el folio está fuera de los autorizados';
  return null;
}

/** Firma RSA-SHA1 sobre el elemento aplanado, en ISO-8859-1. */
function firmaValida(elemento: string, firma: string, llave: ReturnType<typeof createPublicKey>): boolean {
  const aplanado = elemento.replace(/>\s+</g, '><').trim();
  return verify('sha1', Buffer.from(aplanado, 'latin1'), llave, Buffer.from(firma.replace(/\s+/g, ''), 'base64'));
}

function base64Url(base64: string): string {
  return base64.replace(/\s+/g, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function mismoRut(a: string | undefined, b: string): boolean {
  const limpio = (r: string) => r.replace(/[^0-9kK]/g, '').toUpperCase().replace(/^0+/, '');
  return a !== undefined && limpio(a) === limpio(b);
}

function invalido(motivo: string): TimbreRevisado {
  return { estado: 'invalido', motivo };
}
