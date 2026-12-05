import * as forge from 'node-forge';
import { AmbienteSii } from '../../../domain/value-objects/ambiente-sii.vo';
import {
  CERTIFICACION,
  PRODUCCION,
  construirCanjeDeSemilla,
  leerSemilla,
  leerToken,
  obtenerToken,
  servidorDelSii,
} from './autenticacion-sii';
import { enviarSobreDeBoletas } from './envio-boleta-sii';
import { EnvioRechazadoPorElSiiException, SiiNoDisponibleException } from '../../../fiscal.exceptions';
import { type CredencialesDeFirma } from './xmldsig.firmador';

/**
 * ENTRAR AL SII.
 *
 * Las respuestas que se usan acá NO ESTÁN INVENTADAS: son las que contestó el
 * ambiente de certificación del SII el 13-08-2026, copiadas tal cual. Esa es la
 * gracia de estos tests: fijan el formato real, incluido el prefijo `SII:` en
 * unas etiquetas y no en otras, que es justo lo que rompe un parseo hecho a
 * ojo.
 */
describe('Entrar al SII', () => {
  const par = forge.pki.rsa.generateKeyPair({ bits: 1024 });
  const CREDENCIALES: CredencialesDeFirma = {
    llavePrivadaPem: forge.pki.privateKeyToPem(par.privateKey),
    certificadoPem: forge.pki.certificateToPem(crearCertificado(par)),
  };

  /** Respuesta real del SII a la semilla. */
  const SEMILLA_OK =
    '<SII:RESPUESTA xmlns:SII="http://www.sii.cl/XMLSchema"><SII:RESP_BODY>' +
    '<SEMILLA>166284930510</SEMILLA></SII:RESP_BODY>' +
    '<SII:RESP_HDR><ESTADO>00</ESTADO></SII:RESP_HDR></SII:RESPUESTA>';

  /** Respuesta real del SII a un canje con un certificado que no reconoce. */
  const CANJE_RECHAZADO =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<SII:RESPUESTA xmlns:SII="http://www.sii.cl/XMLSchema"><SII:RESP_HDR>' +
    '<ESTADO>10</ESTADO><GLOSA>XML Inválido, elemento «Certificate» no existe, ' +
    'función getCertificado</GLOSA></SII:RESP_HDR></SII:RESPUESTA>';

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

  describe('la semilla', () => {
    it('se lee aunque las etiquetas vengan con prefijo', () => {
      expect(leerSemilla(SEMILLA_OK, CERTIFICACION)).toBe('166284930510');
    });

    it('si no viene, el motivo del SII llega a quien lo tiene que leer', () => {
      const negada =
        '<SII:RESPUESTA><SII:RESP_HDR><ESTADO>10</ESTADO>' +
        '<GLOSA>Servicio no disponible</GLOSA></SII:RESP_HDR></SII:RESPUESTA>';

      expect(() => leerSemilla(negada, CERTIFICACION)).toThrow('Servicio no disponible');
    });

    /**
     * El SII contesta HTTP 200 hasta cuando rechaza, así que mirar el código no
     * sirve. Y cuando se cae de verdad no contesta XML sino una página de su
     * servidor Java. Ahí no hay glosa que mostrar, pero tampoco puede quedar en
     * silencio.
     */
    it('si contesta cualquier otra cosa, igual dice algo', () => {
      expect(() => leerSemilla('<html><title>HTTP Status 500</title></html>', CERTIFICACION)).toThrow(
        /HTTP Status 500/,
      );
    });

    it('dice en qué ambiente pasó, porque hay dos y se confunden', () => {
      expect(() => leerSemilla('', CERTIFICACION)).toThrow(/certificación/);
    });
  });

  describe('el canje por el token', () => {
    it('manda la semilla que el SII entregó, no otra', () => {
      expect(construirCanjeDeSemilla('166284930510', CREDENCIALES)).toContain(
        '<Semilla>166284930510</Semilla>',
      );
    });

    /**
     * ACÁ LA FIRMA ES LA ENVOLVENTE, al revés que en el DTE.
     *
     * El `<Signature>` es hijo del `<getToken>` que está firmando, así que la
     * referencia va vacía (todo el documento) y lleva el transform que le dice
     * al SII que saque la firma antes de calcular el resumen. En el DTE es
     * exactamente al revés, y confundirlos es un error que no da ningún síntoma
     * hasta que el SII rechaza.
     */
    it('LA FIRMA SE EXCLUYE A SÍ MISMA, que es lo contrario del DTE', () => {
      const canje = construirCanjeDeSemilla('1', CREDENCIALES);

      expect(canje).toContain('<Reference URI="">');
      expect(canje).toContain('enveloped-signature');
    });

    it('la firma va adentro del getToken, no al lado', () => {
      const canje = construirCanjeDeSemilla('1', CREDENCIALES);

      expect(canje.endsWith('</Signature></getToken>')).toBe(true);
    });

    /**
     * CON PREFIJO NO FUNCIONA.
     *
     * Probado contra el SII: con `<ds:Signature>` contesta "Error Interno" para
     * cualquier cosa que se le mande, incluso sin certificado. Se cae antes de
     * mirar el documento. Con el espacio de nombres por defecto sí lo lee.
     */
    it('EL BLOQUE DE FIRMA VA SIN PREFIJO, o el SII se cae antes de leerlo', () => {
      const canje = construirCanjeDeSemilla('1', CREDENCIALES);

      expect(canje).toContain('<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">');
      expect(canje).not.toContain('<ds:');
    });

    it('lleva el certificado, que es con lo que el SII decide quién es', () => {
      const canje = construirCanjeDeSemilla('1', CREDENCIALES);

      expect(canje).toMatch(/<X509Certificate>[A-Za-z0-9+/=]+<\/X509Certificate>/);
    });

    it('la firma valida contra la clave pública del certificado', () => {
      const canje = construirCanjeDeSemilla('166284930510', CREDENCIALES);
      const signedInfo = canje.match(/<SignedInfo>[\s\S]*?<\/SignedInfo>/)![0];
      const conNs = signedInfo.replace(
        '<SignedInfo>',
        '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">',
      );
      const md = forge.md.sha1.create();
      md.update(conNs.replace(/<([A-Za-z][\w.:-]*)((?:\s[^<>]*?)?)\s*\/>/g, '<$1$2></$1>'), 'utf8');
      const firma = canje.match(/<SignatureValue>([^<]*)<\/SignatureValue>/)![1];

      expect(par.publicKey.verify(md.digest().bytes(), forge.util.decode64(firma))).toBe(true);
    });

    it('cada semilla da una firma distinta, que es de lo que se trata', () => {
      const a = construirCanjeDeSemilla('111', CREDENCIALES);
      const b = construirCanjeDeSemilla('222', CREDENCIALES);

      expect(a.match(/<SignatureValue>([^<]*)/)![1]).not.toBe(b.match(/<SignatureValue>([^<]*)/)![1]);
    });
  });

  /**
   * A QUÉ SII SE LE HABLA.
   *
   * El dominio ya distingue los dos mundos y sabe por qué importa: los folios de
   * uno no sirven en el otro. Estos tests fijan que acá no haya una segunda
   * noción de ambiente que pueda salirse de la del dominio, que es exactamente
   * por donde se colaría el peor error posible.
   */
  describe('el servidor del SII', () => {
    it('sale del ambiente del dominio, no de una constante elegida a mano', () => {
      expect(servidorDelSii(AmbienteSii.CERTIFICACION)).toBe(CERTIFICACION);
      expect(servidorDelSii(AmbienteSii.PRODUCCION)).toBe(PRODUCCION);
    });

    /**
     * ESTE ES EL QUE IMPORTA. Un CAF de pruebas hablándole al SII de verdad
     * mandaría documentos con folios que no valen, y el papel ya está entregado
     * al cliente cuando se descubre.
     */
    it('EL DE PRUEBAS NUNCA APUNTA AL SII DE VERDAD', () => {
      const pruebas = servidorDelSii(AmbienteSii.CERTIFICACION);

      expect(pruebas.urlSemilla).toContain('apicert.sii.cl');
      expect(pruebas.urlToken).toContain('apicert.sii.cl');
      expect(`${pruebas.urlSemilla} ${pruebas.urlToken}`).not.toMatch(/\/\/api\.sii\.cl/);
    });

    it('y el de verdad tampoco apunta al de pruebas', () => {
      const real = servidorDelSii(AmbienteSii.PRODUCCION);

      expect(real.urlSemilla).toContain('//api.sii.cl');
      expect(`${real.urlSemilla} ${real.urlToken}`).not.toContain('apicert');
    });

    it('los dos ambientes nombran cuál son, porque el nombre sale en los errores', () => {
      expect(servidorDelSii(AmbienteSii.CERTIFICACION).nombre).toBe('certificación');
      expect(servidorDelSii(AmbienteSii.PRODUCCION).nombre).toBe('producción');
    });
  });

  describe('el token', () => {
    it('se lee de la respuesta del SII', () => {
      const ok =
        '<SII:RESPUESTA><SII:RESP_BODY><TOKEN>ABCD1234EFGH</TOKEN></SII:RESP_BODY>' +
        '<SII:RESP_HDR><ESTADO>00</ESTADO></SII:RESP_HDR></SII:RESPUESTA>';

      expect(leerToken(ok, CERTIFICACION)).toBe('ABCD1234EFGH');
    });

    /**
     * EL MENSAJE QUE HAY QUE SABER LEER.
     *
     * "elemento «Certificate» no existe" suena a que falta una etiqueta en el
     * XML, y no es eso: es que el SII no reconoce ese certificado. Se comprobó
     * mandándole uno inventado y uno prestado de un servidor web, los dos bien
     * formados y los dos con esta misma respuesta.
     *
     * Por eso el motivo se pasa tal cual y no se traduce: el día que aparezca
     * con un certificado de verdad, va a querer decir otra cosa.
     */
    it('cuando el SII no reconoce el certificado, lo dice tal cual', () => {
      expect(() => leerToken(CANJE_RECHAZADO, CERTIFICACION)).toThrow(
        /elemento «Certificate» no existe/,
      );
    });

    it('el motivo llega con los acentos puestos', () => {
      expect(() => leerToken(CANJE_RECHAZADO, CERTIFICACION)).toThrow(/Inválido/);
    });
  });

  /**
   * R1.1 del repaso fiscal: si el SII o internet se caen antes de subir, no
   * salió ningún documento. Antes llegaba como "El SII rechazó el envío", la
   * cola sumaba un intento y la espera crecía hasta 60 minutos.
   */
  describe('cuando el SII no está disponible', () => {
    const conCodigo = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: { code } });
    const respuesta = (status: number, cuerpo: string) =>
      ({
        ok: status < 400,
        status,
        headers: { get: () => null },
        arrayBuffer: () => Promise.resolve(Buffer.from(cuerpo, 'latin1')),
      }) as unknown as Response;

    afterEach(() => jest.restoreAllMocks());

    it('sin red al pedir el token, el SII no está disponible: no es un rechazo', async () => {
      jest.spyOn(global, 'fetch').mockImplementation(() => Promise.reject(conCodigo('EAI_AGAIN')));

      const error = await obtenerToken(CREDENCIALES, CERTIFICACION).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(SiiNoDisponibleException);
      expect((error as Error).message).toMatch(/^El SII no está disponible/);
    });

    it('el corte por tiempo al pedir el token tampoco es un rechazo: con el token no sale nada', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockImplementation(() => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')));

      await expect(obtenerToken(CREDENCIALES, CERTIFICACION)).rejects.toBeInstanceOf(SiiNoDisponibleException);
    });

    it('un 503 al pedir la semilla es el SII caído', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValue(respuesta(503, '<html><body>Service Unavailable</body></html>'));

      await expect(obtenerToken(CREDENCIALES, CERTIFICACION)).rejects.toBeInstanceOf(SiiNoDisponibleException);
    });

    it('un 503 al canjear la semilla por el token, también', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(respuesta(200, SEMILLA_OK))
        .mockResolvedValueOnce(respuesta(503, '<html><body>Service Unavailable</body></html>'));

      await expect(obtenerToken(CREDENCIALES, CERTIFICACION)).rejects.toBeInstanceOf(SiiNoDisponibleException);
    });

    it('el SII que contesta y no reconoce el certificado SÍ es un rechazo', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(respuesta(200, SEMILLA_OK))
        .mockResolvedValueOnce(respuesta(200, CANJE_RECHAZADO));

      const error = await obtenerToken(CREDENCIALES, CERTIFICACION).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(EnvioRechazadoPorElSiiException);
      expect(error).not.toBeInstanceOf(SiiNoDisponibleException);
    });

    /**
     * R2.3 del repaso fiscal: estos se leían como "el SII no está disponible".
     * La boleta se reintentaba cada minuto, sin fin, y el aviso decía que no
     * había nada que hacer. Son rechazos: suman intento y, al cuarto, avisan.
     */
    describe('lo que no es una caída, aunque lo parezca (R2.3)', () => {
      const GLOSA_CON_500 =
        '<SII:RESPUESTA xmlns:SII="http://www.sii.cl/XMLSchema"><SII:RESP_HDR>' +
        '<ESTADO>-07</ESTADO><GLOSA>Firma del documento no es valida</GLOSA></SII:RESP_HDR></SII:RESPUESTA>';

      it('un 500 que trae el ESTADO y la GLOSA del SII es un rechazo, con lo que dijo el SII', async () => {
        jest
          .spyOn(global, 'fetch')
          .mockResolvedValueOnce(respuesta(200, SEMILLA_OK))
          .mockResolvedValueOnce(respuesta(500, GLOSA_CON_500));

        const error = await obtenerToken(CREDENCIALES, CERTIFICACION).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(EnvioRechazadoPorElSiiException);
        expect(error).not.toBeInstanceOf(SiiNoDisponibleException);
        expect((error as Error).message).toMatch(/Firma del documento no es valida/);
      });

      it.each(['CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ERR_TLS_CERT_ALTNAME_INVALID', 'SELF_SIGNED_CERT_IN_CHAIN'])(
        'un error de TLS (%s) es un rechazo que manda a revisar la configuración',
        async (codigo) => {
          jest.spyOn(global, 'fetch').mockImplementation(() => Promise.reject(conCodigo(codigo)));

          const error = await obtenerToken(CREDENCIALES, CERTIFICACION).catch((e: unknown) => e);

          expect(error).toBeInstanceOf(EnvioRechazadoPorElSiiException);
          expect(error).not.toBeInstanceOf(SiiNoDisponibleException);
          expect((error as Error).message).toMatch(/revisa la configuración/);
          expect((error as Error).message).toContain(codigo);
        },
      );

      it('una dirección que no existe (ENOTFOUND) es un rechazo que manda a revisar la configuración', async () => {
        jest.spyOn(global, 'fetch').mockImplementation(() => Promise.reject(conCodigo('ENOTFOUND')));

        const error = await obtenerToken(CREDENCIALES, CERTIFICACION).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(EnvioRechazadoPorElSiiException);
        expect(error).not.toBeInstanceOf(SiiNoDisponibleException);
        expect((error as Error).message).toMatch(/la dirección del SII no existe.*revisa la configuración/);
      });

      it('la dirección mal configurada al subir el sobre de boletas también es un rechazo', async () => {
        jest.spyOn(global, 'fetch').mockImplementation(() => Promise.reject(conCodigo('ENOTFOUND')));

        const error = await enviarSobreDeBoletas(
          { nombre: 'EnvioBOLETA.xml', xml: '<EnvioBOLETA/>' },
          { rutEmpresa: '78467868-7', rutFirmante: '21491046-2' },
          'TOKEN',
          CERTIFICACION,
        ).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(EnvioRechazadoPorElSiiException);
        expect(error).not.toBeInstanceOf(SiiNoDisponibleException);
      });
    });

    it('la red caída antes de subir el sobre de boletas es el SII no disponible', async () => {
      jest.spyOn(global, 'fetch').mockImplementation(() => Promise.reject(conCodigo('ECONNREFUSED')));

      await expect(
        enviarSobreDeBoletas(
          { nombre: 'EnvioBOLETA.xml', xml: '<EnvioBOLETA/>' },
          { rutEmpresa: '78467868-7', rutFirmante: '21491046-2' },
          'TOKEN',
          CERTIFICACION,
        ),
      ).rejects.toBeInstanceOf(SiiNoDisponibleException);
    });
  });
});
