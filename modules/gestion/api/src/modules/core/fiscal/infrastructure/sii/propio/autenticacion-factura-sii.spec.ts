import * as forge from 'node-forge';
import {
  CERTIFICACION_FACTURA,
  PRODUCCION_FACTURA,
  construirSobreDeSemilla,
  construirSobreDeToken,
  esPaginaWeb,
  leerParteDelSobre,
  obtenerTokenDeFactura,
  servidorDeFactura,
} from './autenticacion-factura-sii';
import { leerSemilla } from './autenticacion-sii';
import { AmbienteSii } from '../../../domain/value-objects/ambiente-sii.vo';
import { EnvioRechazadoPorElSiiException, SiiNoDisponibleException } from '../../../fiscal.exceptions';
import { type CredencialesDeFirma } from './xmldsig.firmador';

/**
 * ENTRAR POR LA PUERTA DE FACTURA.
 *
 * La forma de los dos sobres está transcrita de los WSDL que publica el SII, y
 * la mitad que no necesita certificado quedó probada contra el ambiente de
 * certificación: la respuesta de abajo es literalmente lo que contestó maullin
 * el 13-08-2026, con la semilla que dio ese día.
 *
 * Lo que fijan estos tests es lo que es fácil de romper sin darse cuenta: el
 * espacio de nombres raro del WSDL, que el documento firmado viaje escapado, y
 * que los dos ambientes no terminen apuntando al mismo servidor por un copiar y
 * pegar.
 */
describe('La autenticación del canal de factura', () => {
  /** Respuesta real de https://maullin.sii.cl/DTEWS/CrSeed.jws */
  const RESPUESTA_DE_MAULLIN =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n' +
    ' <soapenv:Body>\n' +
    '  <ns1:getSeedResponse soapenv:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/" xmlns:ns1="http://DefaultNamespace">\n' +
    '   <ns1:getSeedReturn xsi:type="xsd:string">&lt;?xml version=&quot;1.0&quot; encoding=&quot;UTF-8&quot;?&gt;&lt;SII:RESPUESTA xmlns:SII=&quot;http://www.sii.cl/XMLSchema&quot;&gt;&lt;SII:RESP_BODY&gt;&lt;SEMILLA&gt;166330943224&lt;/SEMILLA&gt;&lt;/SII:RESP_BODY&gt;&lt;SII:RESP_HDR&gt;&lt;ESTADO&gt;00&lt;/ESTADO&gt;&lt;/SII:RESP_HDR&gt;&lt;/SII:RESPUESTA&gt;</ns1:getSeedReturn>\n' +
    '  </ns1:getSeedResponse>\n' +
    ' </soapenv:Body>\n' +
    '</soapenv:Envelope>';

  it('la semilla se saca de la respuesta que contestó el SII de verdad', () => {
    const adentro = leerParteDelSobre(RESPUESTA_DE_MAULLIN, 'getSeedReturn')!;

    expect(leerSemilla(adentro, CERTIFICACION_FACTURA)).toBe('166330943224');
  });

  it('lee la parte aunque venga con prefijo y con atributos', () => {
    expect(leerParteDelSobre('<ns1:getTokenReturn xsi:type="xsd:string">&lt;T/&gt;</ns1:getTokenReturn>', 'getTokenReturn')).toBe(
      '<T/>',
    );
    expect(leerParteDelSobre('<getTokenReturn>listo</getTokenReturn>', 'getTokenReturn')).toBe('listo');
    expect(leerParteDelSobre('<otraCosa>x</otraCosa>', 'getTokenReturn')).toBeNull();
  });

  it('el pedido de semilla no lleva parámetros ni identificación', () => {
    const sobre = construirSobreDeSemilla();

    expect(sobre).toContain('<def:getSeed/>');
    // El espacio de nombres parece un descuido del SII, pero es el del WSDL.
    expect(sobre).toContain('xmlns:def="http://DefaultNamespace"');
    expect(sobre).not.toContain('Semilla');
  });

  it('EL DOCUMENTO FIRMADO VIAJA ESCAPADO, porque es un texto y no un hijo del sobre', () => {
    const sobre = construirSobreDeToken('<getToken><item><Semilla>1</Semilla></item></getToken>');

    expect(sobre).toContain(
      '<pszXml>&lt;getToken&gt;&lt;item&gt;&lt;Semilla&gt;1&lt;/Semilla&gt;&lt;/item&gt;&lt;/getToken&gt;</pszXml>',
    );
    // Si el documento entrara crudo, el sobre tendría dos getToken anidados y el
    // SII leería cualquier cosa menos el parámetro.
    expect(sobre.match(/<getToken>/g)).toBeNull();
  });

  it('el parámetro se llama pszXml, como en el WSDL', () => {
    expect(construirSobreDeToken('<x/>')).toContain('<def:getToken><pszXml>');
  });

  it('distingue una caída del SII de un rechazo, porque no son lo mismo', () => {
    // Esto lo contestó maullin el 13-08-2026 al segundo pedido seguido.
    expect(
      esPaginaWeb(
        '<!DOCTYPE HTML PUBLIC "-//IETF//DTD HTML 2.0//EN">\n<html><head>\n<title>503 Service Unavailable</title>',
      ),
    ).toBe(true);
    expect(esPaginaWeb('  <html><body>lo que sea</body></html>')).toBe(true);
    expect(esPaginaWeb(RESPUESTA_DE_MAULLIN)).toBe(false);
  });

  it('cada ambiente del dominio elige su propio servidor', () => {
    expect(servidorDeFactura(AmbienteSii.CERTIFICACION)).toBe(CERTIFICACION_FACTURA);
    expect(servidorDeFactura(AmbienteSii.PRODUCCION)).toBe(PRODUCCION_FACTURA);
  });

  it('los dos ambientes no comparten una sola URL', () => {
    const pruebas = Object.values(CERTIFICACION_FACTURA).filter((v) => v.startsWith('https'));
    const verdad = Object.values(PRODUCCION_FACTURA).filter((v) => v.startsWith('https'));

    expect(pruebas).toHaveLength(5);
    expect(verdad).toHaveLength(5);
    expect(pruebas.every((url) => url.includes('maullin'))).toBe(true);
    expect(verdad.every((url) => url.includes('palena'))).toBe(true);
  });

  /**
   * R2.3 del repaso fiscal: el Fault SOAP (que por norma llega con un 500),
   * un 500 con la glosa del SII y un 403 en HTML se leían como "el SII no
   * está disponible": se reintentaba sin fin y el aviso decía que no había
   * nada que hacer.
   */
  describe('lo que no es una caída, aunque lo parezca (R2.3)', () => {
    const par = forge.pki.rsa.generateKeyPair({ bits: 1024 });
    const certificado = forge.pki.createCertificate();
    certificado.publicKey = par.publicKey;
    certificado.serialNumber = '01';
    certificado.validity.notBefore = new Date(2026, 0, 1);
    certificado.validity.notAfter = new Date(2028, 0, 1);
    certificado.setSubject([{ name: 'commonName', value: 'PRUEBA' }]);
    certificado.setIssuer([{ name: 'commonName', value: 'PRUEBA' }]);
    certificado.sign(par.privateKey, forge.md.sha256.create());
    const CREDENCIALES: CredencialesDeFirma = {
      llavePrivadaPem: forge.pki.privateKeyToPem(par.privateKey),
      certificadoPem: forge.pki.certificateToPem(certificado),
    };

    const respuesta = (status: number, cuerpo: string) =>
      ({
        ok: status >= 200 && status < 300,
        status,
        headers: { get: () => null },
        arrayBuffer: () => Promise.resolve(Buffer.from(cuerpo, 'utf8')),
      }) as unknown as Response;
    const conCodigo = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: { code } });
    const FAULT =
      '<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">' +
      '<soapenv:Body><soapenv:Fault><faultcode>soapenv:Server.userException</faultcode>' +
      '<faultstring>org.xml.sax.SAXParseException: Premature end of file.</faultstring>' +
      '</soapenv:Fault></soapenv:Body></soapenv:Envelope>';

    afterEach(() => jest.restoreAllMocks());

    async function elError(): Promise<unknown> {
      return obtenerTokenDeFactura(CREDENCIALES, CERTIFICACION_FACTURA).catch((e: unknown) => e);
    }

    it('el Fault SOAP con un 500 es un rechazo, con lo que dijo el servidor', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValue(respuesta(500, FAULT));

      const error = await elError();

      expect(error).toBeInstanceOf(EnvioRechazadoPorElSiiException);
      expect(error).not.toBeInstanceOf(SiiNoDisponibleException);
      expect((error as Error).message).toMatch(/Premature end of file/);
    });

    it('un 500 que trae el ESTADO y la GLOSA del SII (escapados en el sobre) es un rechazo', async () => {
      const conGlosa =
        '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body>' +
        '<ns1:getTokenReturn>&lt;SII:RESPUESTA&gt;&lt;SII:RESP_HDR&gt;&lt;ESTADO&gt;-07&lt;/ESTADO&gt;' +
        '&lt;GLOSA&gt;Firma no valida&lt;/GLOSA&gt;&lt;/SII:RESP_HDR&gt;&lt;/SII:RESPUESTA&gt;</ns1:getTokenReturn>' +
        '</soapenv:Body></soapenv:Envelope>';
      jest.spyOn(global, 'fetch').mockResolvedValue(respuesta(500, conGlosa));

      const error = await elError();

      expect(error).toBeInstanceOf(EnvioRechazadoPorElSiiException);
      expect(error).not.toBeInstanceOf(SiiNoDisponibleException);
      expect((error as Error).message).toMatch(/Firma no valida/);
    });

    it('un 403 en HTML es un rechazo que manda a revisar la configuración', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValue(respuesta(403, '<html><body><h1>403 Forbidden</h1></body></html>'));

      const error = await elError();

      expect(error).toBeInstanceOf(EnvioRechazadoPorElSiiException);
      expect(error).not.toBeInstanceOf(SiiNoDisponibleException);
      expect((error as Error).message).toMatch(/403.*Revisa la configuración/);
    });

    it('un error de TLS es un rechazo que manda a revisar la configuración', async () => {
      jest.spyOn(global, 'fetch').mockImplementation(() => Promise.reject(conCodigo('UNABLE_TO_GET_ISSUER_CERT_LOCALLY')));

      const error = await elError();

      expect(error).toBeInstanceOf(EnvioRechazadoPorElSiiException);
      expect(error).not.toBeInstanceOf(SiiNoDisponibleException);
      expect((error as Error).message).toMatch(/conexión segura.*revisa la configuración/);
    });

    it('un 503 en HTML sigue siendo el SII caído', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValue(respuesta(503, '<html><title>503 Service Unavailable</title></html>'));

      await expect(elError()).resolves.toBeInstanceOf(SiiNoDisponibleException);
    });

    it('la red que no conecta sigue siendo el SII caído', async () => {
      jest.spyOn(global, 'fetch').mockImplementation(() => Promise.reject(conCodigo('ECONNREFUSED')));

      await expect(elError()).resolves.toBeInstanceOf(SiiNoDisponibleException);
    });
  });
});
