import { XmlDeFacturaIlegibleException } from '../../compras.exceptions';

/**
 * DEL ARCHIVO QUE SUBIÓ LA PERSONA AL TEXTO DEL XML.
 *
 * Los DTE viajan en ISO-8859-1, no en UTF-8, y lo declaran en la primera línea.
 * Leerlos como UTF-8 rompe las eñes y los acentos de la razón social y de cada
 * producto: "PIÑA" llegaría como "PI�A" y la memoria del proveedor no lo
 * reconocería nunca más. Por eso el archivo viaja en base64, tal cual está en
 * el disco, y se decodifica acá con la codificación que él mismo declara.
 *
 * También se ataja lo que la gente sube por error, con un mensaje que dice qué
 * subir en vez: el PDF de la factura, o el ZIP en que algunos proveedores
 * mandan el XML.
 */
export function xmlDelArchivo(base64: string): string {
  const bytes = Buffer.from(base64 ?? '', 'base64');
  if (bytes.length === 0) {
    throw new XmlDeFacturaIlegibleException('el archivo viene vacío');
  }

  const inicio = bytes.subarray(0, 300).toString('latin1');
  if (inicio.startsWith('%PDF')) {
    throw new XmlDeFacturaIlegibleException(
      'ese es el PDF de la factura. Sube el archivo XML, que viene en el mismo correo',
    );
  }
  if (inicio.startsWith('PK')) {
    throw new XmlDeFacturaIlegibleException(
      'viene comprimido. Descomprímelo y sube el archivo XML que trae adentro',
    );
  }

  const texto = textoDeLosBytes(bytes);
  if (!texto.trimStart().startsWith('<')) {
    throw new XmlDeFacturaIlegibleException('no es un archivo XML');
  }
  return texto;
}

/**
 * Los bytes del XML como texto, con la codificación que el propio archivo
 * declara. Si no declara ninguna y no es UTF-8 válido, es ISO-8859-1: hay
 * sistemas que la omiten, y leerlo como UTF-8 dejaba la eñe rota sin vuelta atrás.
 */
export function textoDeLosBytes(bytes: Buffer): string {
  const inicio = bytes.subarray(0, 300).toString('latin1');
  if (esLatin1(inicio)) return bytes.toString('latin1');
  if (!declaraCodificacion(inicio)) {
    try {
      return sinMarcaDeOrden(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      return bytes.toString('latin1');
    }
  }
  return sinMarcaDeOrden(bytes.toString('utf8'));
}

function sinMarcaDeOrden(texto: string): string {
  return texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto;
}

function declaraCodificacion(inicio: string): boolean {
  return /encoding\s*=\s*["'][^"']+["']/i.test(inicio);
}

/**
 * El camino de vuelta: el texto como los bytes que eran. Lo que llegó en
 * ISO-8859-1 vuelve en ISO-8859-1; si no, la eñe que se leyó bien volvería rota.
 */
export function bytesDelTexto(xml: string): Buffer {
  return Buffer.from(xml, esLatin1(xml.slice(0, 300)) ? 'latin1' : 'utf8');
}

function esLatin1(inicio: string): boolean {
  const declarada = /encoding\s*=\s*["']([^"']+)["']/i.exec(inicio)?.[1]?.toLowerCase() ?? 'utf-8';
  return /8859-1|latin-?1|1252/.test(declarada);
}
