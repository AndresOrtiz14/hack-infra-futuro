import { XmlDeFacturaIlegibleException } from '../../compras.exceptions';
import { xmlDelArchivo } from './xml-del-archivo';

const enBase64 = (texto: string, codificacion: BufferEncoding) => Buffer.from(texto, codificacion).toString('base64');

describe('del archivo subido al texto del XML', () => {
  it('un XML en ISO-8859-1 conserva sus eñes y acentos', () => {
    // Leído como UTF-8, "PIÑA" llegaba como "PI�A" y la memoria del proveedor
    // no lo reconocía nunca más.
    const xml = '<?xml version="1.0" encoding="ISO-8859-1"?><NmbItem>PIÑA EN ALMÍBAR</NmbItem>';
    expect(xmlDelArchivo(enBase64(xml, 'latin1'))).toContain('PIÑA EN ALMÍBAR');
  });

  it('un XML en UTF-8 también, y sin la marca de orden de bytes', () => {
    const xml = '﻿<?xml version="1.0" encoding="UTF-8"?><NmbItem>PIÑA</NmbItem>';
    const texto = xmlDelArchivo(enBase64(xml, 'utf8'));
    expect(texto.startsWith('<?xml')).toBe(true);
    expect(texto).toContain('PIÑA');
  });

  it('el PDF de la factura se rechaza diciendo qué subir', () => {
    expect(() => xmlDelArchivo(enBase64('%PDF-1.7 ...', 'latin1'))).toThrow(/sube el archivo XML/i);
  });

  it('el ZIP se rechaza diciendo que hay que descomprimirlo', () => {
    expect(() => xmlDelArchivo(enBase64('PK\u0003\u0004...', 'latin1'))).toThrow(/descomprímelo/i);
  });

  it('un archivo vacío o que no es XML se rechaza', () => {
    expect(() => xmlDelArchivo('')).toThrow(XmlDeFacturaIlegibleException);
    expect(() => xmlDelArchivo(enBase64('hola', 'utf8'))).toThrow(/no es un archivo XML/);
  });

  it('un XML en ISO-8859-1 que no declara su codificación igual conserva la eñe', () => {
    const xml = '<?xml version="1.0"?><NmbItem>PIÑA</NmbItem>';
    expect(xmlDelArchivo(enBase64(xml, 'latin1'))).toContain('PIÑA');
  });
});
