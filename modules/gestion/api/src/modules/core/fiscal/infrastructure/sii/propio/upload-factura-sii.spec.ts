import {
  construirSobreDeEstado,
  decodificar,
  esProblemaDeHabilitacion,
  leerEstadoDelEnvio,
  leerRecepcion,
  motivoDelStatus,
  partirRut,
  subirArchivoAlSii,
} from './upload-factura-sii';
import { CERTIFICACION_FACTURA } from './autenticacion-factura-sii';
import { EnvioRechazadoPorElSiiException, EnvioSinRespuestaDelSiiException } from '../../../fiscal.exceptions';

/**
 * SUBIR EL REPORTE Y PREGUNTAR CÓMO LE FUE.
 *
 * La respuesta de la consulta es literal: la contestó el ambiente de
 * certificación el 13-08-2026 a una consulta con un token inventado. Sirve
 * doble, porque además fija el caso que más se va a ver mientras se desarrolla.
 *
 * Lo que se prueba acá es lo que rompe callado: creer que HTTP 200 quiere decir
 * que entró, guardar un número de seguimiento que no existe, y confundir un
 * problema de habilitación del contribuyente con un error del archivo.
 */
describe('El envío por el canal de factura', () => {
  const RECIBIDO =
    '<?xml version="1.0" ?><RECEPCIONDTE><RUTSENDER>1-9</RUTSENDER><RUTCOMPANY>3-5</RUTCOMPANY>' +
    '<FILE>rcof_2026-08-13.xml</FILE><TIMESTAMP>2026-08-13 18:51:44</TIMESTAMP><STATUS>0</STATUS>' +
    '<TRACKID>1234567890</TRACKID></RECEPCIONDTE>';

  it('con STATUS 0 hay número de seguimiento', () => {
    expect(leerRecepcion(RECIBIDO)).toEqual({
      status: 0,
      trackId: '1234567890',
      detalle: null,
    });
  });

  it('CON CUALQUIER OTRO STATUS NO HAY NÚMERO, aunque el SII conteste 200', () => {
    const rechazado = RECIBIDO.replace('<STATUS>0<', '<STATUS>7<');

    expect(leerRecepcion(rechazado).trackId).toBeNull();
  });

  it('el error de esquema viene con el detalle, que es lo que ahorra la revisión', () => {
    const conDetalle =
      '<RECEPCIONDTE><STATUS>7</STATUS><DETAIL><ERROR>LSX-00265: attribute "version" value "3.2" is wrong</ERROR></DETAIL></RECEPCIONDTE>';

    expect(leerRecepcion(conDetalle).detalle).toBe(
      'LSX-00265: attribute "version" value "3.2" is wrong',
    );
    expect(motivoDelStatus(7)).toContain('esquema');
  });

  /**
   * EL 99 SALIÓ REENVIANDO UN ARCHIVO IDÉNTICO a certificación el 09-09-2026:
   * "Archivo ya fue enviado 2 veces... Debe esperar 900 segundos". Antes se
   * traducía como "error interno del SII", que manda a buscar del lado
   * equivocado: no hay nada roto, hay que esperar.
   */
  it('el reenvío del mismo archivo NO es un error interno del SII', () => {
    expect(motivoDelStatus(99)).toContain('ya se envió');
    expect(motivoDelStatus(99)).not.toContain('interno');
  });

  it('UN CÓDIGO QUE NO CONOCEMOS SE DECLARA DESCONOCIDO, no se le inventa una causa', () => {
    expect(motivoDelStatus(77)).toContain('77');
    expect(motivoDelStatus(77)).toContain('no sabemos traducir');
  });

  it('distingue el problema de habilitación, que no se arregla con código', () => {
    expect(esProblemaDeHabilitacion(1)).toBe(true);
    expect(esProblemaDeHabilitacion(6)).toBe(true);
    expect(esProblemaDeHabilitacion(7)).toBe(false);
    expect(motivoDelStatus(1)).toContain('permiso');
    expect(motivoDelStatus(6)).toContain('no está autorizada');
  });

  it('un STATUS que el SII no documenta no se toma por bueno', () => {
    // No dice qué pasó, porque no se sabe. Lo que NO hace es inventar una
    // causa ni dejarlo pasar: antes afirmaba "error interno del SII", que es
    // una acusación al SII y suele ser falsa.
    expect(motivoDelStatus(42)).toContain('42');
    expect(motivoDelStatus(42)).not.toBe('el archivo entró');
    expect(leerRecepcion('<RECEPCIONDTE></RECEPCIONDTE>').trackId).toBeNull();
  });

  describe('la consulta de estado', () => {
    /** Respuesta real de https://maullin.sii.cl/DTEWS/QueryEstUp.jws */
    const RESPUESTA_DE_MAULLIN =
      '<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">' +
      '<soapenv:Body><ns1:getEstUpResponse xmlns:ns1="http://DefaultNamespace">' +
      '<ns1:getEstUpReturn xsi:type="xsd:string">&lt;?xml version=&quot;1.0&quot; encoding=&quot;UTF-8&quot;?&gt;&#xd;' +
      '&lt;SII:RESPUESTA xmlns:SII=&quot;http://www.sii.cl/XMLSchema&quot;&gt;&#xd;    &lt;SII:RESP_HDR&gt;&#xd;' +
      '        &lt;ESTADO&gt;001&lt;/ESTADO&gt;&#xd;        &lt;GLOSA&gt;TOKEN NO EXISTE&lt;/GLOSA&gt;&#xd;' +
      '    &lt;/SII:RESP_HDR&gt;&#xd;&lt;/SII:RESPUESTA&gt;&#xd;</ns1:getEstUpReturn>' +
      '</ns1:getEstUpResponse></soapenv:Body></soapenv:Envelope>';

    it('lee el XML que viene adentro del XML, saltos escapados incluidos', () => {
      const estado = leerEstadoDelEnvio(RESPUESTA_DE_MAULLIN);

      expect(estado.estado).toBe('001');
      expect(estado.glosa).toBe('TOKEN NO EXISTE');
    });

    it('cuenta lo aceptado y lo rechazado cuando el envío ya se procesó', () => {
      const procesado =
        '<getEstUpReturn>&lt;SII:RESPUESTA&gt;&lt;SII:RESP_HDR&gt;&lt;TRACKID&gt;53292&lt;/TRACKID&gt;' +
        '&lt;ESTADO&gt;EPR&lt;/ESTADO&gt;&lt;GLOSA&gt;Envio Procesado&lt;/GLOSA&gt;&lt;/SII:RESP_HDR&gt;' +
        '&lt;SII:RESP_BODY&gt;&lt;INFORMADOS&gt;1&lt;/INFORMADOS&gt;&lt;ACEPTADOS&gt;0&lt;/ACEPTADOS&gt;' +
        '&lt;RECHAZADOS&gt;1&lt;/RECHAZADOS&gt;&lt;REPAROS&gt;0&lt;/REPAROS&gt;&lt;/SII:RESP_BODY&gt;' +
        '&lt;/SII:RESPUESTA&gt;</getEstUpReturn>';

      expect(leerEstadoDelEnvio(procesado)).toEqual({
        estado: 'EPR',
        glosa: 'Envio Procesado',
        trackId: '53292',
        informados: 1,
        aceptados: 0,
        rechazados: 1,
        reparos: 0,
        porTipo: [{ tipo: null, informados: 1, aceptados: 0, rechazados: 1, reparos: 0 }],
      });
    });

    /**
     * F4.2 del ciclo fiscal del 01-12: un `<RESP_BODY>` por tipo de documento.
     *
     * El de un solo tipo es el que trae `docs/PLAN-SET-DE-PRUEBAS.md` (1.12),
     * con su `TIPO_DOCTO`. El de dos tipos NO salió de una respuesta real: está
     * armado según la documentación del SII de la consulta de estado del envío
     * (QueryEstUp), que repite el bloque por cada tipo. Hay que confirmarlo en
     * certificación con un sobre de factura y nota de crédito.
     */
    it('suma los RESP_BODY de cada tipo, no solo el primero', () => {
      const respuesta =
        '<getEstUpReturn>&lt;SII:RESPUESTA&gt;&lt;SII:RESP_HDR&gt;&lt;TRACKID&gt;53292&lt;/TRACKID&gt;' +
        '&lt;ESTADO&gt;EPR&lt;/ESTADO&gt;&lt;GLOSA&gt;Envio Procesado&lt;/GLOSA&gt;&lt;/SII:RESP_HDR&gt;' +
        '&lt;SII:RESP_BODY&gt;&lt;TIPO_DOCTO&gt;33&lt;/TIPO_DOCTO&gt;&lt;INFORMADOS&gt;1&lt;/INFORMADOS&gt;' +
        '&lt;ACEPTADOS&gt;1&lt;/ACEPTADOS&gt;&lt;RECHAZADOS&gt;0&lt;/RECHAZADOS&gt;&lt;REPAROS&gt;0&lt;/REPAROS&gt;&lt;/SII:RESP_BODY&gt;' +
        '&lt;SII:RESP_BODY&gt;&lt;TIPO_DOCTO&gt;61&lt;/TIPO_DOCTO&gt;&lt;INFORMADOS&gt;1&lt;/INFORMADOS&gt;' +
        '&lt;ACEPTADOS&gt;0&lt;/ACEPTADOS&gt;&lt;RECHAZADOS&gt;1&lt;/RECHAZADOS&gt;&lt;REPAROS&gt;0&lt;/REPAROS&gt;&lt;/SII:RESP_BODY&gt;' +
        '&lt;/SII:RESPUESTA&gt;</getEstUpReturn>';

      const estado = leerEstadoDelEnvio(respuesta);

      expect(estado).toMatchObject({ estado: 'EPR', informados: 2, aceptados: 1, rechazados: 1, reparos: 0 });
      expect(estado.porTipo).toEqual([
        { tipo: 33, informados: 1, aceptados: 1, rechazados: 0, reparos: 0 },
        { tipo: 61, informados: 1, aceptados: 0, rechazados: 1, reparos: 0 },
      ]);
    });

    it('lee el TIPO_DOCTO de la respuesta de un solo tipo', () => {
      const respuesta =
        '<SII:RESPUESTA><SII:RESP_HDR><TRACKID>53292</TRACKID><ESTADO>EPR</ESTADO><GLOSA>Envio Procesado</GLOSA></SII:RESP_HDR>' +
        '<SII:RESP_BODY><TIPO_DOCTO>56</TIPO_DOCTO><INFORMADOS>1</INFORMADOS><ACEPTADOS>0</ACEPTADOS>' +
        '<RECHAZADOS>1</RECHAZADOS><REPAROS>0</REPAROS></SII:RESP_BODY></SII:RESPUESTA>';

      expect(leerEstadoDelEnvio(respuesta).porTipo).toEqual([
        { tipo: 56, informados: 1, aceptados: 0, rechazados: 1, reparos: 0 },
      ]);
    });

    it('sin RESP_BODY (todavía en proceso, o un error) los números quedan en null', () => {
      expect(leerEstadoDelEnvio(RESPUESTA_DE_MAULLIN)).toMatchObject({ aceptados: null, rechazados: null, porTipo: [] });
    });

    it('los parámetros se llaman como en el WSDL, no como en los ejemplos que circulan', () => {
      const sobre = construirSobreDeEstado('76881221-7', '1234567890', 'ABCDEFGHIJKLM');

      expect(sobre).toContain('<RutCompania>76881221</RutCompania>');
      expect(sobre).toContain('<DvCompania>7</DvCompania>');
      expect(sobre).toContain('<TrackId>1234567890</TrackId>');
      expect(sobre).toContain('<Token>ABCDEFGHIJKLM</Token>');
      expect(sobre).not.toContain('<Rut>');
    });
  });

  describe('los detalles que rompen callado', () => {
    it('el RUT va partido en número y dígito', () => {
      expect(partirRut('76881221-7')).toEqual(['76881221', '7']);
      expect(partirRut('45000054-k')).toEqual(['45000054', 'K']);
      expect(() => partirRut('76.881.221-7')).toThrow(/sin puntos/);
      expect(() => partirRut('768812217')).toThrow();
    });

    it('la codificación se lee del archivo, no se elige de antemano', () => {
      const enUtf8 = Buffer.from('<?xml version="1.0" encoding="UTF-8"?><a>ñ</a>', 'utf8');
      const enLatin = Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><a>ñ</a>', 'latin1');

      expect(decodificar(enUtf8)).toContain('ñ');
      expect(decodificar(enLatin)).toContain('ñ');
    });
  });

  /**
   * ESTO ES LO QUE LE COSTÓ UNA TARDE AL PROYECTO.
   *
   * Con el `FormData` de Node, `fetch` manda el cuerpo por pedazos y sin decir
   * cuánto pesa. El CGI del SII lee `CONTENT_LENGTH`, no lo encuentra, y se
   * queda con el archivo cortado: contesta STATUS 7 "el esquema del archivo es
   * inválido" apuntando a la última línea, y uno se va a revisar un XML que
   * está perfecto. Medido contra certificación el 09-09-2026 con el mismo
   * archivo: con FormData, STATUS 7; armado a mano, STATUS 0.
   */
  describe('cómo sale el archivo por el cable', () => {
    const RECIBIDO_OK =
      '<?xml version="1.0" ?><RECEPCIONDTE><STATUS>0</STATUS><TRACKID>0258129474</TRACKID></RECEPCIONDTE>';
    const XML = '<?xml version="1.0" encoding="ISO-8859-1"?><ConsumoFolios><A>1</A></ConsumoFolios>';

    let pedido: { headers: Record<string, string>; body: unknown };

    beforeEach(async () => {
      jest.spyOn(global, 'fetch').mockImplementation(((_url: string, init: RequestInit) => {
        pedido = { headers: init.headers as Record<string, string>, body: init.body };
        return Promise.resolve({
          ok: true,
          status: 200,
          arrayBuffer: () => Promise.resolve(Buffer.from(RECIBIDO_OK, 'latin1')),
        });
      }) as unknown as typeof fetch);

      await subirArchivoAlSii(
        { nombre: 'RCOF.xml', xml: XML },
        { rutEmpresa: '78467868-7', rutFirmante: '21491046-2' },
        'TOKENFALSO123',
        CERTIFICACION_FACTURA,
      );
    });

    afterEach(() => jest.restoreAllMocks());

    it('EL CUERPO VA COMPLETO Y CON LARGO CONOCIDO, no por pedazos', () => {
      expect(Buffer.isBuffer(pedido.body)).toBe(true);
    });

    it('el Content-Type lo ponemos nosotros, con nuestro separador', () => {
      expect(pedido.headers['Content-Type']).toMatch(/^multipart\/form-data; boundary=-{26}\d{24}$/);
    });

    it('el XML llega entero, con su etiqueta de cierre', () => {
      expect((pedido.body as Buffer).toString('latin1')).toContain(XML);
    });

    it('el RUT del firmante y el de la empresa van partidos, cada uno en su campo', () => {
      const cuerpo = (pedido.body as Buffer).toString('latin1');

      expect(cuerpo).toContain('name="rutSender"\r\n\r\n21491046\r\n');
      expect(cuerpo).toContain('name="dvSender"\r\n\r\n2\r\n');
      expect(cuerpo).toContain('name="rutCompany"\r\n\r\n78467868\r\n');
      expect(cuerpo).toContain('name="dvCompany"\r\n\r\n7\r\n');
    });
  });

  /** El mismo cuidado que en boleta: el archivo que salió sin respuesta puede estar recibido. */
  describe('cuando el SII no contesta la subida', () => {
    const subir = () =>
      subirArchivoAlSii(
        { nombre: 'EnvioDTE.xml', xml: '<EnvioDTE/>' },
        { rutEmpresa: '78467868-7', rutFirmante: '21491046-2' },
        'TOKEN',
        CERTIFICACION_FACTURA,
      );
    const fetchQue = (falla: () => Error) =>
      jest.spyOn(global, 'fetch').mockImplementation(() => Promise.reject(falla()));

    afterEach(() => jest.restoreAllMocks());

    it('el corte por tiempo queda en duda', async () => {
      fetchQue(() => new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
      await expect(subir()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    /** F4.1 del ciclo fiscal del 01-12: la respuesta rara justo después de subir. */
    const contesta = (status: number, cuerpo: string | (() => Promise<ArrayBuffer>)) =>
      jest.spyOn(global, 'fetch').mockImplementation((() =>
        Promise.resolve({
          ok: status >= 200 && status < 300,
          status,
          headers: { get: () => null },
          arrayBuffer: typeof cuerpo === 'string' ? () => Promise.resolve(Buffer.from(cuerpo, 'latin1')) : cuerpo,
        })) as unknown as typeof fetch);

    it('el corte después de las cabeceras queda en duda', async () => {
      contesta(200, () => Promise.reject(Object.assign(new TypeError('terminated'), { cause: { code: 'UND_ERR_SOCKET' } })));
      await expect(subir()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it.each([502, 503, 504])('un %i con una página web queda en duda', async (status) => {
      contesta(status, '<!DOCTYPE HTML PUBLIC "-//IETF//DTD HTML 2.0//EN"><html>Bad Gateway</html>');
      await expect(subir()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('un 200 con una página web queda en duda', async () => {
      contesta(200, '<HTML><BODY>Servicio no disponible</BODY></HTML>');
      await expect(subir()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('un 200 que no es la respuesta del SII queda en duda', async () => {
      contesta(200, 'ok');
      await expect(subir()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('STATUS 0 sin número de seguimiento queda en duda: el archivo entró', async () => {
      contesta(200, '<?xml version="1.0" ?><RECEPCIONDTE><STATUS>0</STATUS></RECEPCIONDTE>');
      await expect(subir()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('un STATUS distinto de 0 sigue siendo rechazo: el SII dijo que no', async () => {
      contesta(200, '<?xml version="1.0" ?><RECEPCIONDTE><STATUS>7</STATUS><ERROR>esquema</ERROR></RECEPCIONDTE>');
      await expect(subir()).rejects.toBeInstanceOf(EnvioRechazadoPorElSiiException);
    });

    it('un 4xx sigue siendo rechazo', async () => {
      contesta(403, '<html>prohibido</html>');
      await expect(subir()).rejects.toBeInstanceOf(EnvioRechazadoPorElSiiException);
    });

    it('la red caída antes de mandar es un fallo limpio', async () => {
      fetchQue(() => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }));
      await expect(subir()).rejects.toBeInstanceOf(EnvioRechazadoPorElSiiException);
    });
  });
});
