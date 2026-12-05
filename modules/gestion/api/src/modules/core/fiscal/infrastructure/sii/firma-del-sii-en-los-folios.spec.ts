import * as forge from 'node-forge';
import { FirmaDelSiiEnLosFolios } from './firma-del-sii-en-los-folios';

/**
 * LA FIRMA DEL SII EN EL ARCHIVO DE FOLIOS, SIN CONEXIÓN (24-10-2026).
 *
 * El nodo `<CAF>` de abajo es el de un archivo REAL de pruebas de GESTIO SPA
 * (folios 1 al 20 de boleta, 10-09-2026), sin la llave privada: es lo mismo que
 * va dentro del timbre de cada documento, así que es público. Con la llave del
 * SII que va en el código, su firma valida; tocado en un solo carácter, no.
 */
const CAF_REAL_DE_PRUEBAS =
  '<AUTORIZACION><CAF version="1.0">\n<DA>\n<RE>78467868-7</RE>\n<RS>GESTIO SPA</RS>\n<TD>39</TD>\n' +
  '<RNG><D>1</D><H>20</H></RNG>\n<FA>2026-09-10</FA>\n' +
  '<RSAPK><M>yFnJHzqccMxuGIY4okqAs1ZleLd909edqYImm68zlLEiXPWXlXm1ZfQFgL9ehkToNhpfcdAXLzNey9+NGwjz8w==</M><E>Aw==</E></RSAPK>\n' +
  '<IDK>100</IDK>\n</DA>\n' +
  '<FRMA algoritmo="SHA1withRSA">b4SwK2UW7kpI5zLOJopbNfoMLAM7NmrdReHarjeViBtPAZctjMAdGNg1t3hdPc3Z+cFsEOc/fKkkl+AVojKcWQ==</FRMA>\n' +
  '</CAF></AUTORIZACION>';

describe('La firma del SII en el archivo de folios', () => {
  const revisor = new FirmaDelSiiEnLosFolios();

  it('el archivo real del SII valida con la llave del SII', () => {
    expect(revisor.revisar(CAF_REAL_DE_PRUEBAS)).toBe('valida');
  });

  it('cambiar el rango, aunque sea un número, rompe la firma', () => {
    expect(revisor.revisar(CAF_REAL_DE_PRUEBAS.replace('<H>20</H>', '<H>2000</H>'))).toBe('invalida');
    expect(revisor.revisar(CAF_REAL_DE_PRUEBAS.replace('<RE>78467868-7</RE>', '<RE>76123456-0</RE>'))).toBe('invalida');
  });

  it('un archivo armado y firmado con otra llave no pasa por del SII', () => {
    const llaves = forge.pki.rsa.generateKeyPair({ bits: 512 });
    const da = '<DA><RE>78467868-7</RE><RS>GESTIO SPA</RS><TD>39</TD><RNG><D>1</D><H>20</H></RNG><FA>2026-09-10</FA><IDK>100</IDK></DA>';
    const md = forge.md.sha1.create();
    md.update(da);
    const firma = forge.util.encode64(llaves.privateKey.sign(md));
    const armado = `<AUTORIZACION><CAF version="1.0">${da}<FRMA algoritmo="SHA1withRSA">${firma}</FRMA></CAF></AUTORIZACION>`;
    expect(revisor.revisar(armado)).toBe('invalida');
    // Y con esa otra llave como si fuera del SII, sí: la revisión es la firma, no el texto.
    const conEsaLlave = new FirmaDelSiiEnLosFolios({ '100': forge.pki.publicKeyToPem(llaves.publicKey) });
    expect(conEsaLlave.revisar(armado)).toBe('valida');
  });

  it('la firma y la llave se leen del mismo <DA>: lo de afuera no cuenta (01-12-2026)', () => {
    // Un <IDK> falso afuera no elige la llave.
    expect(revisor.revisar(CAF_REAL_DE_PRUEBAS.replace('<AUTORIZACION>', '<AUTORIZACION><IDK>999</IDK>'))).toBe('valida');
    // Un segundo <DA> inventado adelante deja el archivo sin revisar como válido.
    const conOtroDa = CAF_REAL_DE_PRUEBAS.replace('<AUTORIZACION>', '<AUTORIZACION><DA><RNG><D>1</D><H>500000</H></RNG></DA>');
    expect(revisor.revisar(conOtroDa)).toBe('invalida');
  });

  it('la llave privada tiene que ser la pareja de la pública que firmó el SII', () => {
    const delCaf = forge.pki.rsa.generateKeyPair({ bits: 512, e: 0x10001 });
    const base64 = (n: forge.jsbn.BigInteger) => {
      const hex = n.toString(16);
      return forge.util.encode64(forge.util.hexToBytes(hex.length % 2 === 0 ? hex : `0${hex}`));
    };
    const da =
      `<DA><RE>78467868-7</RE><TD>39</TD><RNG><D>1</D><H>20</H></RNG><FA>2026-09-10</FA>` +
      `<RSAPK><M>${base64(delCaf.publicKey.n)}</M><E>${base64(delCaf.publicKey.e)}</E></RSAPK><IDK>100</IDK></DA>`;
    const con = (pem: string) => `<AUTORIZACION><CAF version="1.0">${da}</CAF><RSASK>${pem}</RSASK></AUTORIZACION>`;
    expect(revisor.llavePrivadaCalza(con(forge.pki.privateKeyToPem(delCaf.privateKey)))).toBe(true);
    const otra = forge.pki.rsa.generateKeyPair({ bits: 512, e: 0x10001 });
    expect(revisor.llavePrivadaCalza(con(forge.pki.privateKeyToPem(otra.privateKey)))).toBe(false);
    expect(revisor.llavePrivadaCalza(con('no es una llave'))).toBe(false);
    expect(revisor.llavePrivadaCalza(`<AUTORIZACION><CAF version="1.0">${da}</CAF></AUTORIZACION>`)).toBe(false);
    // El archivo real publicado no trae la privada.
    expect(revisor.llavePrivadaCalza(CAF_REAL_DE_PRUEBAS)).toBe(false);
  });

  it('sin firma es inválido, y una llave que no se conoce no se puede revisar', () => {
    expect(revisor.revisar(CAF_REAL_DE_PRUEBAS.replace(/<FRMA[^>]*>[^<]*<\/FRMA>/, ''))).toBe('invalida');
    expect(revisor.revisar(CAF_REAL_DE_PRUEBAS.replace('<IDK>100</IDK>', '<IDK>999</IDK>'))).toBe('sin_llave');
  });
});
