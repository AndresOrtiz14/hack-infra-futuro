import * as forge from 'node-forge';
import { ArchivoCafNoReconocidoException } from '../../../fiscal.exceptions';
import { extraerLlavesDelCaf } from './caf-llave.parser';

/**
 * LA LLAVE CON LA QUE SE TIMBRA CADA BOLETA.
 *
 * Mientras el timbrado lo hacía el proveedor, del CAF solo leíamos el rango de
 * folios: el archivo entero se le mandaba a él y se arreglaba solo. Para
 * timbrar nosotros hay que sacarle dos cosas que están adentro y nunca habíamos
 * tocado: la llave privada que firma el timbre, y el nodo `<CAF>` que va copiado
 * dentro de cada documento.
 *
 * Lo que estos tests fijan no es el parseo. Es que la llave SIRVA para firmar de
 * verdad, que el nodo salga sin que le movamos ni un espacio, y que un archivo
 * malo se rechace cuando el comerciante lo sube y no cuando está vendiendo.
 */
describe('Las llaves que vienen dentro del CAF', () => {
  /** Las del SII son de 512 bits. Acá además hace los tests rápidos. */
  const par = forge.pki.rsa.generateKeyPair({ bits: 512 });
  const LLAVE_PEM = forge.pki.privateKeyToPem(par.privateKey).trim();

  /** Un CAF con la forma y la indentación con que llega del SII. */
  function cafCon(llavePem: string): string {
    return `<AUTORIZACION>
  <CAF version="1.0">
    <DA>
      <RE>10932507-4</RE>
      <RS>MINIMARKET DE PRUEBA</RS>
      <TD>39</TD>
      <RNG><D>1</D><H>100</H></RNG>
      <FA>2026-08-11</FA>
      <RSAPK><M>abc</M><E>Aw==</E></RSAPK>
      <IDK>100</IDK>
    </DA>
    <FRMA algoritmo="SHA1withRSA">firma-del-sii</FRMA>
  </CAF>
  <RSASK>
${llavePem}
  </RSASK>
  <RSAPUBK>-----BEGIN PUBLIC KEY-----\nxxx\n-----END PUBLIC KEY-----</RSAPUBK>
</AUTORIZACION>`;
  }

  it('SACA UNA LLAVE QUE DE VERDAD FIRMA, que es lo único que importa de ella', () => {
    const { privadaPem } = extraerLlavesDelCaf(cafCon(LLAVE_PEM));

    // No basta con que el texto se parezca a una llave: tiene que poder firmar
    // con SHA1withRSA, que es el algoritmo exacto que el SII exige en el timbre.
    const llave = forge.pki.privateKeyFromPem(privadaPem);
    const resumen = forge.md.sha1.create();
    resumen.update('el <DD> de un documento', 'utf8');
    const firma = llave.sign(resumen);

    const comprobacion = forge.md.sha1.create();
    comprobacion.update('el <DD> de un documento', 'utf8');
    expect(par.publicKey.verify(comprobacion.digest().bytes(), firma)).toBe(true);
  });

  /**
   * El nodo va firmado por el SII y se copia dentro de cada documento. Si al
   * pasar por acá le sacáramos un espacio o le cambiáramos una comilla, esa
   * firma dejaría de validar y el SII rechazaría todo lo timbrado con ese CAF.
   * Y no se notaría hasta que llegue el veredicto, con las boletas ya
   * entregadas.
   */
  it('DEVUELVE EL NODO DEL SII TAL CUAL, con su indentación y sus atributos', () => {
    const { nodoCafXml } = extraerLlavesDelCaf(cafCon(LLAVE_PEM));

    expect(nodoCafXml.startsWith('<CAF version="1.0">')).toBe(true);
    expect(nodoCafXml.endsWith('</CAF>')).toBe(true);
    // Se conserva lo de adentro sin reordenar ni normalizar.
    expect(nodoCafXml).toContain('<RNG><D>1</D><H>100</H></RNG>');
    expect(nodoCafXml).toContain('<FRMA algoritmo="SHA1withRSA">firma-del-sii</FRMA>');
    // Y NO se lleva puesto lo que viene después del nodo.
    expect(nodoCafXml).not.toContain('RSASK');
  });

  it('el archivo equivocado se rechaza al SUBIRLO, no al vender', () => {
    const sinLlave = cafCon(LLAVE_PEM).replace(/<RSASK>[\s\S]*?<\/RSASK>/, '');

    expect(() => extraerLlavesDelCaf(sinLlave)).toThrow(ArchivoCafNoReconocidoException);
    expect(() => extraerLlavesDelCaf(sinLlave)).toThrow(/timbrar/);
  });

  it('una llave ilegible también se rechaza, aunque la etiqueta esté', () => {
    // Pasa con archivos truncados a medio bajar, que es más común de lo que
    // parece. Sin esta comprobación el CAF quedaría cargado y con folios
    // disponibles, y la falla aparecería recién en la primera venta.
    const rota = cafCon('-----BEGIN RSA PRIVATE KEY-----\nesto no es base64\n-----END RSA PRIVATE KEY-----');

    expect(() => extraerLlavesDelCaf(rota)).toThrow(ArchivoCafNoReconocidoException);
  });

  /**
   * El mensaje de esa excepción llega hasta la pantalla del comerciante. Si
   * arrastrara el error de la librería, arrastraría con él un pedazo de la
   * llave privada, que es lo que firma sus documentos tributarios.
   */
  it('NUNCA muestra la llave, ni cuando falla al leerla', () => {
    const secreto = 'ESTO-ES-LA-LLAVE-DEL-COMERCIANTE';
    const rota = cafCon(`-----BEGIN RSA PRIVATE KEY-----\n${secreto}\n-----END RSA PRIVATE KEY-----`);

    try {
      extraerLlavesDelCaf(rota);
      fail('debió rechazar el archivo');
    } catch (error) {
      expect((error as Error).message).not.toContain(secreto);
      expect((error as Error).message).not.toContain('BEGIN RSA');
    }
  });

  it('no se confunde cuando el nodo viene sin atributos', () => {
    const sinVersion = cafCon(LLAVE_PEM).replace('<CAF version="1.0">', '<CAF>');

    expect(extraerLlavesDelCaf(sinVersion).nodoCafXml.startsWith('<CAF>')).toBe(true);
  });
});
