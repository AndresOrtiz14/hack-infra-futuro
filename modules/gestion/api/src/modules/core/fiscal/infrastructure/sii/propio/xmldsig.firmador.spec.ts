import * as forge from 'node-forge';
import {
  canonicalizar,
  firmarDocumento,
  firmarElemento,
  firmarElementoEnvuelto,
  type CredencialesDeFirma,
} from './xmldsig.firmador';

/**
 * LA FIRMA DEL DOCUMENTO.
 *
 * El camino feliz ya está probado de la forma más dura posible:
 * `scripts/comparar-con-simpleapi.ts` firma el mismo documento que el proveedor
 * y el resumen, la firma y la clave pública salen idénticos. Repetir eso acá no
 * agregaría nada.
 *
 * Lo que estos tests fijan son las reglas que, mal hechas, producen un documento
 * que se imprime perfecto y el SII rechaza después. Son tres, y las tres son
 * fáciles de romper sin darse cuenta al tocar el constructor del documento.
 */
describe('La firma del documento', () => {
  const par = forge.pki.rsa.generateKeyPair({ bits: 1024 });
  const certificado = crearCertificado(par);
  const CREDENCIALES: CredencialesDeFirma = {
    llavePrivadaPem: forge.pki.privateKeyToPem(par.privateKey),
    certificadoPem: forge.pki.certificateToPem(certificado),
  };

  /** Un documento con la forma real: saltos de Windows entre etiquetas. */
  const DOCUMENTO = '<Documento ID="T_1">\r\n<Encabezado>\r\n<Folio>7</Folio>\r\n</Encabezado>\r\n</Documento>';

  function crearCertificado(claves: forge.pki.rsa.KeyPair): forge.pki.Certificate {
    const cert = forge.pki.createCertificate();
    cert.publicKey = claves.publicKey;
    cert.serialNumber = '01';
    cert.validity.notBefore = new Date(2026, 0, 1);
    cert.validity.notAfter = new Date(2028, 0, 1);
    const sujeto = [{ name: 'commonName', value: 'PRUEBA' }];
    cert.setSubject(sujeto);
    cert.setIssuer(sujeto);
    cert.sign(claves.privateKey, forge.md.sha256.create());
    return cert;
  }

  function valor(xml: string, etiqueta: string): string {
    return xml.match(new RegExp(`<${etiqueta}>([\\s\\S]*?)</${etiqueta}>`))?.[1] ?? '(no está)';
  }

  function resumenBase64(texto: string): string {
    const md = forge.md.sha1.create();
    md.update(texto, 'utf8');
    return forge.util.encode64(md.digest().bytes());
  }

  /**
   * LA REGLA QUE MÁS CUESTA VER.
   *
   * El documento viaja al SII con saltos de Windows, pero la canonicalización
   * los convierte a Unix ANTES de calcular el resumen. Firmar los bytes tal como
   * salen da una firma que no valida, y el SII rechaza sin explicar por qué.
   */
  it('EL RESUMEN SE CALCULA SOBRE LOS SALTOS UNIX, no sobre los que viajan', () => {
    const firma = firmarDocumento(DOCUMENTO, 'T_1', CREDENCIALES);

    expect(valor(firma, 'DigestValue')).toBe(resumenBase64(DOCUMENTO.replace(/\r\n/g, '\n')));
    // Y la prueba de que la elección importa: sobre los bytes crudos da otro.
    expect(valor(firma, 'DigestValue')).not.toBe(resumenBase64(DOCUMENTO));
  });

  it('la firma valida contra la clave pública del certificado', () => {
    const firma = firmarDocumento(DOCUMENTO, 'T_1', CREDENCIALES);

    // Se verifica como verifica el SII: el SignedInfo canonicalizado y CON el
    // espacio de nombres que hereda de su padre.
    const signedInfo = firma.match(/<SignedInfo>[\s\S]*?<\/SignedInfo>/)![0];
    const conNs = signedInfo.replace('<SignedInfo>', '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">');
    const md = forge.md.sha1.create();
    md.update(canonicalizar(conNs), 'utf8');

    expect(par.publicKey.verify(md.digest().bytes(), forge.util.decode64(valor(firma, 'SignatureValue')))).toBe(true);
  });

  /**
   * Sin el espacio de nombres, el resumen del SignedInfo se calcula sobre otro
   * texto y la firma no valida. Es el error clásico de quien firma el fragmento
   * suelto sin acordarse de que hereda el `xmlns` del `<Signature>`.
   */
  it('el SignedInfo se firma CON el espacio de nombres que hereda', () => {
    const firma = firmarDocumento(DOCUMENTO, 'T_1', CREDENCIALES);
    const signedInfo = firma.match(/<SignedInfo>[\s\S]*?<\/SignedInfo>/)![0];

    const sinNs = forge.md.sha1.create();
    sinNs.update(canonicalizar(signedInfo), 'utf8');

    // Firmado sin el xmlns, NO valida: prueba que el que se usó lo lleva.
    let valida = false;
    try {
      valida = par.publicKey.verify(sinNs.digest().bytes(), forge.util.decode64(valor(firma, 'SignatureValue')));
    } catch {
      valida = false;
    }
    expect(valida).toBe(false);
  });

  it('la referencia apunta al identificador del documento', () => {
    const firma = firmarDocumento(DOCUMENTO, 'T_639221818035110640', CREDENCIALES);

    expect(firma).toContain('<Reference URI="#T_639221818035110640">');
  });

  it('usa los algoritmos que el SII exige y ninguno más', () => {
    const firma = firmarDocumento(DOCUMENTO, 'T_1', CREDENCIALES);

    expect(firma).toContain('Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"');
    expect(firma).toContain('Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"');
    expect(firma).toContain('Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"');
  });

  /**
   * El transform `enveloped-signature` se usa cuando la firma está DENTRO de lo
   * que firma. Acá la firma es hermana del documento y lo referencia por su
   * `ID`, así que no tiene que excluirse a sí misma. Ponerlo de más también
   * hace que el SII rechace.
   */
  it('NO lleva el transform de firma envolvente, que acá sobra', () => {
    expect(firmarDocumento(DOCUMENTO, 'T_1', CREDENCIALES)).not.toContain('enveloped-signature');
  });

  /**
   * Y la excepción a lo anterior, que es la que se olvida: el resumen de ventas
   * diarias apunta a un `ID` como el sobre, pero además declara el transform
   * envolvente. No hace falta, porque la firma es hermana de lo que firma, pero
   * así vienen los reportes que el SII ya aceptó y así se manda.
   */
  it('el resumen de ventas diarias apunta al ID Y declara el transform envolvente', () => {
    const firma = firmarElementoEnvuelto(DOCUMENTO, 'T_1', CREDENCIALES, []);

    expect(firma).toContain('<Reference URI="#T_1">');
    expect(firma).toContain('enveloped-signature');
    // Y el resumen es el mismo que el de la otra forma: lo que cambia es lo que
    // se declara, no lo que se firma.
    expect(valor(firma, 'DigestValue')).toBe(
      valor(firmarElemento(DOCUMENTO, 'T_1', CREDENCIALES, []), 'DigestValue'),
    );
  });

  it('lleva la clave pública suelta y también dentro del certificado', () => {
    const firma = firmarDocumento(DOCUMENTO, 'T_1', CREDENCIALES);

    expect(valor(firma, 'Modulus')).not.toBe('(no está)');
    expect(valor(firma, 'Exponent')).toBe('AQAB');
    // El certificado va sin las líneas de PEM ni saltos.
    expect(valor(firma, 'X509Certificate')).not.toContain('BEGIN CERTIFICATE');
    expect(valor(firma, 'X509Certificate')).not.toMatch(/\s/);
  });

  it('el mismo documento da siempre la misma firma', () => {
    expect(firmarDocumento(DOCUMENTO, 'T_1', CREDENCIALES)).toBe(
      firmarDocumento(DOCUMENTO, 'T_1', CREDENCIALES),
    );
  });

  it('un documento distinto da un resumen distinto', () => {
    const a = firmarDocumento(DOCUMENTO, 'T_1', CREDENCIALES);
    const b = firmarDocumento(DOCUMENTO.replace('<Folio>7</Folio>', '<Folio>8</Folio>'), 'T_1', CREDENCIALES);

    expect(valor(a, 'DigestValue')).not.toBe(valor(b, 'DigestValue'));
  });

  describe('la canonicalización acotada', () => {
    it('convierte los saltos de Windows en Unix', () => {
      expect(canonicalizar('<a>1</a>\r\n<b>2</b>')).toBe('<a>1</a>\n<b>2</b>');
    });

    it('expande las etiquetas vacías, con y sin atributos', () => {
      expect(canonicalizar('<Transform Algorithm="x" />')).toBe('<Transform Algorithm="x"></Transform>');
      expect(canonicalizar('<Vacia/>')).toBe('<Vacia></Vacia>');
    });

    it('no toca el contenido de los valores', () => {
      expect(canonicalizar('<a>uno / dos</a>')).toBe('<a>uno / dos</a>');
    });
  });

  /**
   * LOS ESPACIOS DE NOMBRES HEREDADOS.
   *
   * Aparecen al firmar el sobre: el `<SetDTE>` se canonicaliza suelto pero vive
   * dentro de un `<EnvioBOLETA>` que declara dos. La canonicalización obliga a
   * que el elemento de arriba del fragmento los declare él mismo.
   *
   * El documento no los necesitaba, y por eso este caso se descubrió recién con
   * el sobre.
   */
  describe('los espacios de nombres que se heredan', () => {
    const SOBRE = [
      { prefijo: '', uri: 'http://www.sii.cl/SiiDte' },
      { prefijo: 'xsi', uri: 'http://www.w3.org/2001/XMLSchema-instance' },
    ];

    it('se declaran en el elemento de arriba del fragmento', () => {
      const salida = canonicalizar('<SetDTE ID="X"><a>1</a></SetDTE>', SOBRE);

      expect(salida).toContain('xmlns="http://www.sii.cl/SiiDte"');
      expect(salida).toContain('xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"');
    });

    /**
     * El orden no es libre. Un orden distinto da otro texto, otro resumen y una
     * firma que no valida, sin ningún mensaje que explique por qué.
     */
    it('VAN ANTES DE LOS ATRIBUTOS, y el de por defecto primero', () => {
      expect(canonicalizar('<SetDTE ID="X"></SetDTE>', SOBRE)).toBe(
        '<SetDTE xmlns="http://www.sii.cl/SiiDte"' +
          ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ID="X"></SetDTE>',
      );
    });

    it('si el elemento ya declara uno, gana el suyo y no se duplica', () => {
      const salida = canonicalizar('<SetDTE xmlns="http://otro/">x</SetDTE>', SOBRE);

      expect(salida).toContain('xmlns="http://otro/"');
      expect(salida).not.toContain('http://www.sii.cl/SiiDte');
    });

    it('solo toca el primer elemento, no los de adentro', () => {
      const salida = canonicalizar('<SetDTE><DTE>x</DTE></SetDTE>', SOBRE);

      expect(salida).toContain('<DTE>x</DTE>');
      expect(salida.match(/xmlns=/g)).toHaveLength(1);
    });

    /**
     * ESTE ES EL QUE COSTÓ ENCONTRAR.
     *
     * El `<SignedInfo>` hereda el espacio de nombres de la firma, que es lo
     * evidente, pero TAMBIÉN los prefijados que estén declarados más arriba y
     * que la firma no pise. Se descubrió porque los dos SignedInfo salían
     * idénticos carácter por carácter y las firmas distintas: si el texto es el
     * mismo y la firma no, lo que cambia es lo que se canonicaliza.
     */
    it('LA FIRMA CAMBIA SEGÚN LO QUE HEREDE, aunque el SignedInfo se vea igual', () => {
      const suelto = firmarDocumento(DOCUMENTO, 'T_1', CREDENCIALES);
      const dentroDelSobre = firmarElemento(DOCUMENTO, 'T_1', CREDENCIALES, SOBRE);

      // El mismo resumen NO, porque el fragmento firmado también cambia.
      // Pero el texto del SignedInfo sí se ve igual salvo por ese resumen.
      const si = (x: string) => x.match(/<SignedInfo>[\s\S]*?<\/SignedInfo>/)![0];
      expect(si(suelto).replace(/<DigestValue>[^<]*/, '')).toBe(
        si(dentroDelSobre).replace(/<DigestValue>[^<]*/, ''),
      );
      // Y sin embargo las firmas son distintas.
      expect(valor(suelto, 'SignatureValue')).not.toBe(valor(dentroDelSobre, 'SignatureValue'));
    });
  });
});
