import { EnvioRechazadoPorElSiiException, EnvioSinRespuestaDelSiiException } from '../../../fiscal.exceptions';
import {
  consultarEnvioDeBoletas,
  enviarSobreDeBoletas,
  leerEstadoDelEnvioDeBoletas,
  leerFecha,
  leerRecepcionDeBoletas,
  terminoBien,
  yaTermino,
} from './envio-boleta-sii';
import { CERTIFICACION, PRODUCCION } from './autenticacion-sii';

/**
 * MANDAR LAS BOLETAS.
 *
 * Los cuerpos de abajo son los ejemplos de la especificación del SII, tal cual.
 * Lo que se prueba es lo que rompe callado: el número de seguimiento largo, los
 * campos que llegan en null justo cuando importan, las dos fechas al revés, y
 * la confusión entre "procesado" y "aprobado".
 */
describe('El envío de boletas al SII', () => {
  const RECIBIDO = JSON.stringify({
    rut_emisor: '45000054-K',
    rut_envia: '83154595-0',
    trackid: 1014,
    fecha_recepcion: '2020-09-01 20:30:10',
    estado: 'REC',
    file: 'boleta-2020-09-01-001.xml',
  });

  it('el sobre y la autenticación NO van al mismo servidor', () => {
    for (const ambiente of [CERTIFICACION, PRODUCCION]) {
      expect(new URL(ambiente.urlEnvio).host).not.toBe(new URL(ambiente.urlToken).host);
      // Y la consulta vuelve al de la autenticación, no al del envío.
      expect(new URL(ambiente.urlConsulta).host).toBe(new URL(ambiente.urlToken).host);
    }
  });

  it('el número de seguimiento se guarda entero, aunque tenga quince dígitos', () => {
    const largo = RECIBIDO.replace('"trackid":1014', '"trackid":999999999999999');

    expect(leerRecepcionDeBoletas(largo, null).trackId).toBe('999999999999999');
  });

  it('sin número de seguimiento no hay envío que seguir', () => {
    expect(() => leerRecepcionDeBoletas('{"estado":"RCH"}', null)).toThrow(/no devolvió número/);
  });

  it('guarda cuánto pidió esperar el SII', () => {
    expect(leerRecepcionDeBoletas(RECIBIDO, 10)).toEqual({
      trackId: '1014',
      estado: 'REC',
      fechaRecepcion: '2020-09-01 20:30:10',
      esperaSugerida: 10,
    });
  });

  describe('la consulta del estado', () => {
    const PROCESADO = JSON.stringify({
      rut_emisor: '45000054-K',
      trackid: 1014,
      fecha_recepcion: '30/07/2020 07:57:42',
      estado: 'EPR',
      estadistica: [
        { tipo: 39, informados: 3, aceptados: 2, rechazados: 1, reparos: 0 },
        { tipo: 41, informados: 1, aceptados: 0, rechazados: 0, reparos: 1 },
      ],
      detalle_rep_rech: [
        {
          tipo: 39,
          folio: 1202,
          estado: 'RCH',
          descripcion: 'Dte Rechazado',
          error: [
            { seccion: 'CRT', linea: 155, nivel: 3, codigo: 11, descripcion: 'algo', detalle: 'el detalle' },
          ],
        },
      ],
    });

    it('EPR NO ES APROBADO: puede traer boletas rechazadas adentro', () => {
      const consulta = leerEstadoDelEnvioDeBoletas(PROCESADO);

      expect(consulta.estado).toBe('EPR');
      expect(yaTermino(consulta.estado)).toBe(true);
      // Y sin embargo:
      expect(terminoBien(consulta)).toBe(false);
      expect(consulta.estadistica[0].rechazados).toBe(1);
    });

    it('un envío sin rechazos sí terminó bien', () => {
      const limpio = leerEstadoDelEnvioDeBoletas(
        JSON.stringify({
          estado: 'EPR',
          estadistica: [{ tipo: 39, informados: 3, aceptados: 3, rechazados: 0, reparos: 0 }],
          detalle_rep_rech: [],
        }),
      );

      expect(terminoBien(limpio)).toBe(true);
    });

    it('EL TIPO Y EL FOLIO PUEDEN VENIR EN NULL, y es cuando más falta hace leer el error', () => {
      const sinIdentificar = leerEstadoDelEnvioDeBoletas(
        JSON.stringify({
          estado: 'RSC',
          detalle_rep_rech: [
            {
              tipo: null,
              folio: null,
              estado: 'RCH',
              descripcion: 'Error de schema',
              error: [{ seccion: 'ENV', nivel: 3, codigo: 1, descripcion: 'no valida' }],
            },
          ],
        }),
      );

      expect(sinIdentificar.reparos[0].tipo).toBeNull();
      expect(sinIdentificar.reparos[0].folio).toBeNull();
      expect(sinIdentificar.reparos[0].errores[0].descripcion).toBe('no valida');
    });

    it('junta la descripción y el detalle del error, que vienen partidos', () => {
      expect(leerEstadoDelEnvioDeBoletas(PROCESADO).reparos[0].errores[0].descripcion).toBe(
        'algo: el detalle',
      );
    });

    it('sigue preguntando mientras el SII no haya terminado', () => {
      expect(yaTermino('REC')).toBe(false);
      expect(yaTermino('PRD')).toBe(false);
      expect(yaTermino('SOK')).toBe(false);
      expect(yaTermino('RSC')).toBe(true);
      expect(yaTermino('VOF')).toBe(true);
    });
  });

  describe('las dos fechas del mismo recurso', () => {
    it('el envío la manda al derecho y la consulta al revés', () => {
      const delEnvio = leerFecha('2020-09-01 20:30:10', 'envio')!;
      const deLaConsulta = leerFecha('30/07/2020 07:57:42', 'consulta')!;

      expect([delEnvio.getFullYear(), delEnvio.getMonth() + 1, delEnvio.getDate()]).toEqual([2020, 9, 1]);
      expect([deLaConsulta.getFullYear(), deLaConsulta.getMonth() + 1, deLaConsulta.getDate()]).toEqual([
        2020, 7, 30,
      ]);
    });

    it('UN PARSER COMPARTIDO LEERÍA EL 03/08 COMO 8 DE MARZO, así que no comparten', () => {
      // El mismo texto, leído con el formato del otro endpoint, no se entiende.
      expect(leerFecha('03/08/2026 10:00:00', 'envio')).toBeNull();
      expect(leerFecha('2026-08-03 10:00:00', 'consulta')).toBeNull();
    });
  });

  /**
   * LA MISMA TRAMPA QUE EN EL CANAL DE FACTURA, y acá cuesta más caro porque
   * por acá van las boletas de todos los días. Con el `FormData` de Node el
   * cuerpo sale por pedazos y sin largo declarado, y el SII se queda con el
   * sobre cortado. Ver `multipart-del-sii.ts`.
   */
  describe('cómo sale el sobre por el cable', () => {
    const RECIBIDO_OK = '{"trackid":"123456789012345","estado":"REC"}';
    const XML = '<?xml version="1.0" encoding="ISO-8859-1"?><EnvioBOLETA><A>1</A></EnvioBOLETA>';

    let pedido: { headers: Record<string, string>; body: unknown };

    beforeEach(async () => {
      jest.spyOn(global, 'fetch').mockImplementation(((_url: string, init: RequestInit) => {
        pedido = { headers: init.headers as Record<string, string>, body: init.body };
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          arrayBuffer: () => Promise.resolve(Buffer.from(RECIBIDO_OK, 'utf8')),
        });
      }) as unknown as typeof fetch);

      await enviarSobreDeBoletas(
        { nombre: 'EnvioBOLETA.xml', xml: XML },
        { rutEmpresa: '78467868-7', rutFirmante: '21491046-2' },
        'TOKENFALSO123',
        CERTIFICACION,
      );
    });

    afterEach(() => jest.restoreAllMocks());

    it('EL CUERPO VA COMPLETO Y CON LARGO CONOCIDO, no por pedazos', () => {
      expect(Buffer.isBuffer(pedido.body)).toBe(true);
    });

    it('el Content-Type lo ponemos nosotros, con nuestro separador', () => {
      expect(pedido.headers['Content-Type']).toMatch(/^multipart\/form-data; boundary=-{26}\d{24}$/);
    });

    it('el sobre llega entero', () => {
      expect((pedido.body as Buffer).toString('latin1')).toContain(XML);
    });

    it('el token sigue viajando en la cookie, no en Authorization', () => {
      expect(pedido.headers.Cookie).toBe('TOKEN=TOKENFALSO123');
      expect(pedido.headers.Authorization).toBeUndefined();
    });
  });

  /**
   * CALLARSE NO ES RECHAZAR. Si el sobre ya salió y la respuesta no llega (más
   * de 60 segundos, o la conexión se cae a mitad), el SII puede tenerlo. Antes
   * eso era un rechazo más y el sobre se reenviaba con los mismos folios.
   */
  describe('cuando el SII no contesta', () => {
    const XML = '<EnvioBOLETA/>';
    const mandar = () =>
      enviarSobreDeBoletas(
        { nombre: 'EnvioBOLETA.xml', xml: XML },
        { rutEmpresa: '78467868-7', rutFirmante: '21491046-2' },
        'TOKEN',
        CERTIFICACION,
      );
    const fetchQue = (falla: () => Error) =>
      jest.spyOn(global, 'fetch').mockImplementation(() => Promise.reject(falla()));
    const conCodigo = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: { code } });

    afterEach(() => jest.restoreAllMocks());

    it('un RECHAZO de verdad (el SII contestó que no) sigue siendo rechazo', async () => {
      jest.spyOn(global, 'fetch').mockImplementation((() =>
        Promise.resolve({
          ok: false,
          status: 400,
          headers: { get: () => null },
          arrayBuffer: () => Promise.resolve(Buffer.from('{"error":"archivo malo"}', 'utf8')),
        })) as unknown as typeof fetch);

      await expect(mandar()).rejects.toBeInstanceOf(EnvioRechazadoPorElSiiException);
    });

    it('el CORTE POR TIEMPO con el sobre ya mandado queda en duda', async () => {
      fetchQue(() => new DOMException('The operation was aborted due to timeout', 'TimeoutError'));

      await expect(mandar()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('la conexión que se cae a mitad también queda en duda', async () => {
      fetchQue(() => conCodigo('ECONNRESET'));

      await expect(mandar()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('la RED CAÍDA ANTES DE MANDAR es un fallo limpio: el SII no pudo recibir nada', async () => {
      for (const code of ['ENOTFOUND', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT']) {
        fetchQue(() => conCodigo(code));
        await expect(mandar()).rejects.toBeInstanceOf(EnvioRechazadoPorElSiiException);
        jest.restoreAllMocks();
      }
    });

    /**
     * F4.1 del ciclo fiscal del 01-12: la respuesta rara justo después de subir.
     * Antes el cuerpo se leía fuera del try y todo esto salía como rechazo: los
     * documentos se soltaban y viajaban otra vez con los mismos folios.
     */
    const contesta = (status: number, cuerpo: string | (() => Promise<ArrayBuffer>)) =>
      jest.spyOn(global, 'fetch').mockImplementation((() =>
        Promise.resolve({
          ok: status >= 200 && status < 300,
          status,
          headers: { get: () => null },
          arrayBuffer: typeof cuerpo === 'string' ? () => Promise.resolve(Buffer.from(cuerpo, 'utf8')) : cuerpo,
        })) as unknown as typeof fetch);

    it('el CORTE DESPUÉS DE LAS CABECERAS queda en duda', async () => {
      contesta(200, () => Promise.reject(Object.assign(new TypeError('terminated'), { cause: { code: 'UND_ERR_SOCKET' } })));

      await expect(mandar()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('el TIEMPO QUE SE AGOTA LEYENDO EL CUERPO queda en duda', async () => {
      contesta(200, () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')));

      await expect(mandar()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it.each([502, 503, 504])('un %i con una página web queda en duda', async (status) => {
      contesta(status, '<!DOCTYPE html><html><body>Service Unavailable</body></html>');

      await expect(mandar()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('un 500 sin página web también queda en duda', async () => {
      contesta(500, '{"error":"interno"}');

      await expect(mandar()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('un 200 con una página web queda en duda', async () => {
      contesta(200, '<html><body>Mantención</body></html>');

      await expect(mandar()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('un 200 que no es JSON queda en duda', async () => {
      contesta(200, '{"trackid": 12');

      await expect(mandar()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('un 200 sin número de seguimiento y sin estado queda en duda', async () => {
      contesta(200, '{"rut_emisor":"78467868-7"}');

      await expect(mandar()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('un 200 RECIBIDO pero sin número de seguimiento queda en duda', async () => {
      contesta(200, '{"estado":"REC"}');

      await expect(mandar()).rejects.toBeInstanceOf(EnvioSinRespuestaDelSiiException);
    });

    it('un 200 con un estado de rechazo y sin número sigue siendo rechazo', async () => {
      contesta(200, '{"estado":"RCH"}');

      await expect(mandar()).rejects.toBeInstanceOf(EnvioRechazadoPorElSiiException);
    });

    it('el 405 (demasiadas peticiones) y el 401 siguen siendo rechazo: el SII no lo tomó', async () => {
      for (const status of [405, 401, 404]) {
        contesta(status, '<html>no</html>');
        await expect(mandar()).rejects.toBeInstanceOf(EnvioRechazadoPorElSiiException);
        jest.restoreAllMocks();
      }
    });

    it('una CONSULTA con un 503 no deja nada en duda: no mandó ningún sobre', async () => {
      contesta(503, '<html>caído</html>');

      await expect(consultarEnvioDeBoletas('78467868-7', '123', 'TOKEN', CERTIFICACION)).rejects.toBeInstanceOf(
        EnvioRechazadoPorElSiiException,
      );
    });

    it('una CONSULTA que se corta no deja nada en duda: no mandó ningún sobre', async () => {
      fetchQue(() => new DOMException('The operation was aborted due to timeout', 'TimeoutError'));

      await expect(consultarEnvioDeBoletas('78467868-7', '123', 'TOKEN', CERTIFICACION)).rejects.toBeInstanceOf(
        EnvioRechazadoPorElSiiException,
      );
    });
  });
});
