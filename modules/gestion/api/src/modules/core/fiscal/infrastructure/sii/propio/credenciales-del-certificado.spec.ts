import * as forge from 'node-forge';
import { credencialesParaFirmar } from './credenciales-del-certificado';

/**
 * SACAR LA LLAVE DE FIRMA DEL `.pfx`.
 *
 * El test que justifica todo este archivo es el de la cadena: un certificado
 * tributario chileno casi siempre viene acompañado del de su autoridad, y
 * agarrar el que no es produce una firma que no valida. El SII la rechaza sin
 * explicar, y desde afuera se ve como si el certificado estuviera malo.
 */
describe('Las credenciales para firmar', () => {
  const CLAVE = 'la-clave-del-archivo';

  /** Un par de certificados como vienen de verdad: la autoridad y el titular. */
  function armarCadena(): {
    pfx: Buffer;
    llaveDelTitular: forge.pki.rsa.PrivateKey;
    certificadoDelTitular: forge.pki.Certificate;
    certificadoDeLaAutoridad: forge.pki.Certificate;
  } {
    const autoridad = forge.pki.rsa.generateKeyPair({ bits: 1024 });
    const titular = forge.pki.rsa.generateKeyPair({ bits: 1024 });

    const certAutoridad = crear(autoridad.publicKey, 'AUTORIDAD DE PRUEBA', 'AUTORIDAD DE PRUEBA');
    certAutoridad.sign(autoridad.privateKey, forge.md.sha256.create());

    const certTitular = crear(titular.publicKey, 'JUAN PEREZ', 'AUTORIDAD DE PRUEBA');
    // Firmado POR la autoridad: así es una cadena de verdad y no dos sueltos.
    certTitular.sign(autoridad.privateKey, forge.md.sha256.create());

    const asn1 = forge.pkcs12.toPkcs12Asn1(
      titular.privateKey,
      // El orden es a propósito el peor: la autoridad primero, para que agarrar
      // "el primero que aparezca" dé el resultado equivocado.
      [certAutoridad, certTitular],
      CLAVE,
    );

    return {
      pfx: Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary'),
      llaveDelTitular: titular.privateKey,
      certificadoDelTitular: certTitular,
      certificadoDeLaAutoridad: certAutoridad,
    };
  }

  function crear(
    publica: forge.pki.rsa.PublicKey,
    nombre: string,
    emisor: string,
  ): forge.pki.Certificate {
    const cert = forge.pki.createCertificate();
    cert.publicKey = publica;
    cert.serialNumber = '01';
    cert.validity.notBefore = new Date(2026, 0, 1);
    cert.validity.notAfter = new Date(2028, 0, 1);
    cert.setSubject([{ name: 'commonName', value: nombre }]);
    cert.setIssuer([{ name: 'commonName', value: emisor }]);
    return cert;
  }

  /**
   * EL TEST QUE JUSTIFICA EL ARCHIVO.
   *
   * En el contenedor están los dos certificados y la autoridad va primera.
   * Quedarse con "el primero" daría el de la autoridad, la firma saldría hecha
   * con una llave que no le corresponde, y el SII la rechazaría sin decir por
   * qué. Se emparejan por la clave pública, que es lo que comparten llave y
   * certificado.
   */
  it('ELIGE EL CERTIFICADO DEL TITULAR, no el de la autoridad que lo emitió', () => {
    const { pfx, certificadoDelTitular, certificadoDeLaAutoridad } = armarCadena();

    const credenciales = credencialesParaFirmar(pfx, CLAVE);

    expect(credenciales.certificadoPem).toBe(forge.pki.certificateToPem(certificadoDelTitular));
    expect(credenciales.certificadoPem).not.toBe(
      forge.pki.certificateToPem(certificadoDeLaAutoridad),
    );
  });

  it('la llave que devuelve es la del certificado que devuelve', () => {
    const { pfx } = armarCadena();

    const credenciales = credencialesParaFirmar(pfx, CLAVE);

    // La prueba de que van juntas: se firma con una y se verifica con la otra.
    const llave = forge.pki.privateKeyFromPem(credenciales.llavePrivadaPem);
    const certificado = forge.pki.certificateFromPem(credenciales.certificadoPem);
    const resumen = forge.md.sha1.create();
    resumen.update('lo que sea', 'utf8');
    const firma = llave.sign(resumen);

    const publica = certificado.publicKey as forge.pki.rsa.PublicKey;
    expect(publica.verify(resumen.digest().bytes(), firma)).toBe(true);
  });

  it('devuelve la llave y el certificado en PEM, listos para firmar', () => {
    const { pfx } = armarCadena();

    const credenciales = credencialesParaFirmar(pfx, CLAVE);

    expect(credenciales.llavePrivadaPem).toContain('BEGIN RSA PRIVATE KEY');
    expect(credenciales.certificadoPem).toContain('BEGIN CERTIFICATE');
  });

  /**
   * Equivocarse de archivo y equivocarse de clave se ven exactamente igual
   * desde afuera, así que el mensaje tiene que nombrar las dos posibilidades.
   * Quien sube el archivo es el comerciante, y este es su error más probable.
   */
  it('con la clave equivocada dice las dos causas posibles, no una', () => {
    const { pfx } = armarCadena();

    expect(() => credencialesParaFirmar(pfx, 'otra-clave')).toThrow(/\.pfx.*clave del certificado/s);
  });

  it('si el archivo no es un .pfx, lo dice en vez de reventar', () => {
    expect(() => credencialesParaFirmar(Buffer.from('esto es un pdf, no un pfx'), CLAVE)).toThrow(
      /no pudimos abrirlo/,
    );
  });

  /**
   * Un `.pfx` puede traer solo el certificado, sin la llave. Sirve para
   * mostrarlo pero no para firmar, y conviene decirlo con esas palabras.
   */
  it('si trae el certificado pero no la llave, avisa que no sirve para firmar', () => {
    const par = forge.pki.rsa.generateKeyPair({ bits: 1024 });
    const cert = crear(par.publicKey, 'SIN LLAVE', 'SIN LLAVE');
    cert.sign(par.privateKey, forge.md.sha256.create());
    // `toPkcs12Asn1` con `null` como llave arma un contenedor de solo certificados.
    const asn1 = forge.pkcs12.toPkcs12Asn1(null, [cert], CLAVE);
    const soloCertificado = Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary');

    expect(() => credencialesParaFirmar(soloCertificado, CLAVE)).toThrow(/no.*la llave privada/);
  });
});
