import { EventEmitter } from 'node:events';
import type { ClientRequest } from 'node:http';
import {
  camposDelFormulario,
  motivoDeLaPagina,
  ESPERA_MAXIMA_POR_PANTALLA_MS,
  porHttps,
  servidorDeFolios,
  solicitarFoliosAlSii,
  type PeticionAlSii,
  type RespuestaDelSii,
  type TransporteDelSii,
} from './folios-sii';
import { AmbienteSii } from '../../../domain/value-objects/ambiente-sii.vo';
import { FoliosAsignadosSinCargarException, FoliosRechazadosPorElSiiException } from '../../../fiscal.exceptions';

/**
 * PEDIRLE FOLIOS AL SII.
 *
 * Las páginas de acá son recortes de las de verdad, tomadas de una solicitud que
 * el SII contestó el 11-09-2026 en certificación. Importa que sean textuales:
 * todo el recorrido depende de leer campos escondidos de un HTML que no
 * controlamos, y un test escrito con HTML inventado no probaría eso.
 *
 * Lo que fijan: que la cadena se siga en orden, que los campos de cada pantalla
 * viajen a la siguiente, y sobre todo QUÉ PASA CUANDO EL SII DICE QUE NO, que es
 * el caso que de verdad va a ocurrir y el que no puede quedar mudo.
 */
describe('Pedirle folios al SII', () => {
  const CREDENCIALES = { llavePrivadaPem: 'llave', certificadoPem: 'certificado' };

  const ELEGIR_DOCUMENTO = `
    <FORM NAME="form1" METHOD="POST" ACTION="/cvc_cgi/dte/of_confirma_folio">
    <INPUT NAME="RUT_EMP" readonly value = "78467868" TYPE=Text>
    <input name="CANT_DOCTOS" type=text size=8>
    </FORM>`;

  const CONFIRMAR = `
    <form name="form1" method="post" action="/cvc_cgi/dte/of_genera_folio">
    <input name="NOMUSU" type="hidden" value="DANILO IGNACIO PALAVECINO FUENTEALBA">
    <input name="FOLIO_INI" type="hidden" value="43">
    <input name="FOLIO_FIN" type="hidden" value="44">
    <input name="DIA" type="hidden" value="11">
    <input name="MES" type="hidden" value="09">
    <input name="ANO" type="hidden" value="2026">
    <input name="RUT_EMP" type="hidden" value="78467868">
    <input name="DV_EMP" type="hidden" value="7">
    <input name="COD_DOCTO" type="hidden" value="39">
    <input name="CANT_DOCTOS" type="hidden" value="2">
    <input name="ACEPTAR" type="submit" value="Obtener Folios">
    </form>`;

  const BAJAR = `
    <form name="form1" method="post" action="/cvc_cgi/dte/of_genera_archivo">
    <input name="RUT_EMP" type="hidden" value="78467868">
    <input name="DV_EMP" type="hidden" value="7">
    <input name="COD_DOCTO" type="hidden" value="39">
    <input name="FOLIO_INI" type="hidden" value="43">
    <input name="FOLIO_FIN" type="hidden" value="44">
    <input name="FECHA" type="hidden" value="2026-09-11">
    <input name="ACEPTAR" type="submit" value="AQUI">
    </form>`;

  const CAF = '<?xml version="1.0"?>\n<AUTORIZACION><CAF version="1.0"><DA><RE>78467868-7</RE></DA></CAF></AUTORIZACION>';

  /** Un SII de mentira que contesta según a qué página se le pregunte. */
  function siiQueContesta(paginas: Record<string, string>): {
    transporte: TransporteDelSii;
    pedidos: PeticionAlSii[];
  } {
    const pedidos: PeticionAlSii[] = [];
    const transporte: TransporteDelSii = (peticion): Promise<RespuestaDelSii> => {
      pedidos.push(peticion);
      const pagina = Object.keys(paginas).find((clave) => peticion.url.includes(clave));
      return Promise.resolve({
        status: 200,
        cookies: peticion.url.includes('CAutInicio') ? ['TOKEN=abc; path=/', 'NETSCAPE_L=1'] : [],
        cuerpo: pagina ? paginas[pagina] : '',
      });
    };
    return { transporte, pedidos };
  }

  const TODO_BIEN = {
    CAutInicio: '<html>entró</html>',
    of_solicita_folios_dcto: ELEGIR_DOCUMENTO,
    of_confirma_folio: CONFIRMAR,
    of_genera_folio: BAJAR,
    of_genera_archivo: CAF,
  };

  it('recorre las cinco pantallas y vuelve con el CAF', async () => {
    const { transporte, pedidos } = siiQueContesta(TODO_BIEN);

    const folios = await solicitarFoliosAlSii(
      { rutEmpresa: '78467868-7', tipoDte: 39, cantidad: 2 },
      CREDENCIALES,
      AmbienteSii.CERTIFICACION,
      transporte,
    );

    expect(folios).toEqual({ desde: 43, hasta: 44, xmlCaf: CAF });
    expect(pedidos.map((p) => p.url.split('/').pop())).toEqual([
      'CAutInicio.cgi',
      'of_solicita_folios_dcto',
      'of_confirma_folio',
      'of_genera_folio',
      'of_genera_archivo',
    ]);
  });

  it('la sesión viaja en las cookies a todas las pantallas', async () => {
    const { transporte, pedidos } = siiQueContesta(TODO_BIEN);

    await solicitarFoliosAlSii(
      { rutEmpresa: '78467868-7', tipoDte: 39, cantidad: 2 },
      CREDENCIALES,
      AmbienteSii.CERTIFICACION,
      transporte,
    );

    // Sin las cookies, el SII contesta la pantalla de login y el recorrido se
    // cae en la siguiente vuelta sin decir por qué.
    for (const peticion of pedidos.slice(1)) {
      expect(peticion.cookies).toBe('TOKEN=abc; NETSCAPE_L=1');
    }
  });

  it('lo que confirma el SII es lo que se manda a la pantalla siguiente', async () => {
    const { transporte, pedidos } = siiQueContesta(TODO_BIEN);

    await solicitarFoliosAlSii(
      { rutEmpresa: '78467868-7', tipoDte: 39, cantidad: 2 },
      CREDENCIALES,
      AmbienteSii.CERTIFICACION,
      transporte,
    );

    // El rango lo elige el SII, no nosotros: sale de su pantalla y se le
    // devuelve tal cual.
    const generar = pedidos.find((p) => p.url.includes('of_genera_folio'))!;
    expect(generar.cuerpo).toContain('FOLIO_INI=43');
    expect(generar.cuerpo).toContain('FOLIO_FIN=44');
    expect(generar.cuerpo).toContain('NOMUSU=DANILO%20IGNACIO%20PALAVECINO%20FUENTEALBA');
    expect(generar.cuerpo).toContain('ACEPTAR=Obtener%20Folios');
  });

  it('repite el motivo del SII cuando no entrega los folios', async () => {
    const negativa = `<html><body>
      SOLICITUD DE TIMBRAJE ELECTRONICO DE DOCUMENTOS
      El contribuyente no puede emitir este tipo de documento tributario
      electr&oacute;nico porque no registra Verificaci&oacute;n de Actividades.
      </body></html>`;
    const { transporte } = siiQueContesta({ ...TODO_BIEN, of_confirma_folio: negativa });

    // Que el motivo llegue entero es el punto: es lo único que le dice al dueño
    // qué trámite le falta, y no hay código de error que lo reemplace.
    await expect(
      solicitarFoliosAlSii(
        { rutEmpresa: '78467868-7', tipoDte: 33, cantidad: 5 },
        CREDENCIALES,
        AmbienteSii.CERTIFICACION,
        transporte,
      ),
    ).rejects.toThrow(/no registra Verificación de Actividades/);
  });

  /**
   * ANTES Y DESPUÉS DE "OBTENER FOLIOS" SON DOS ERRORES DISTINTOS. Antes es un
   * rechazo: volver a intentar no quema nada. Después el rango ya es del
   * contribuyente, y pedir de nuevo quemaría otro.
   */
  describe('rechazo antes de asignar o rango asignado sin cargar', () => {
    const pedir = (transporte: TransporteDelSii) =>
      solicitarFoliosAlSii(
        { rutEmpresa: '78467868-7', tipoDte: 39, cantidad: 2 },
        CREDENCIALES,
        AmbienteSii.CERTIFICACION,
        transporte,
      );

    it('el SII dice que no en la confirmación: es un rechazo, no un rango asignado', async () => {
      const { transporte } = siiQueContesta({ ...TODO_BIEN, of_confirma_folio: '<html>no autorizado</html>' });

      const error: unknown = await pedir(transporte).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(FoliosRechazadosPorElSiiException);
      expect(error).not.toBeInstanceOf(FoliosAsignadosSinCargarException);
    });

    it('no da por buenos unos folios si el archivo no vino: el rango quedó asignado y se sabe cuál', async () => {
      const { transporte } = siiQueContesta({ ...TODO_BIEN, of_genera_archivo: '<html>error</html>' });

      const error: unknown = await pedir(transporte).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(FoliosAsignadosSinCargarException);
      expect(error).toMatchObject({ code: 'FOLIOS_ASIGNADOS_SIN_CARGAR', rango: { desde: 43, hasta: 44 } });
    });

    it('si después de "Obtener Folios" no aparece el archivo para bajar, también es un rango asignado', async () => {
      const { transporte } = siiQueContesta({ ...TODO_BIEN, of_genera_folio: '<html>error</html>' });

      await expect(pedir(transporte)).rejects.toMatchObject({
        code: 'FOLIOS_ASIGNADOS_SIN_CARGAR',
        rango: { desde: 43, hasta: 44 },
      });
    });

    it('si la conexión se corta bajando el archivo, el rango asignado no se da por rechazado', async () => {
      const { transporte: bien } = siiQueContesta(TODO_BIEN);
      const transporte: TransporteDelSii = (peticion, credenciales) =>
        peticion.url.includes('of_genera_archivo')
          ? Promise.reject(new Error('socket hang up'))
          : bien(peticion, credenciales);

      await expect(pedir(transporte)).rejects.toMatchObject({
        code: 'FOLIOS_ASIGNADOS_SIN_CARGAR',
        rango: { desde: 43, hasta: 44 },
        motivo: 'se cortó la comunicación con el SII',
        detalleTecnico: 'socket hang up',
      });
    });
  });

  it('sin sesión no sigue, y dice que puede ser el certificado', async () => {
    const transporte: TransporteDelSii = () =>
      Promise.resolve({ status: 200, cookies: [], cuerpo: '<html>login</html>' });

    await expect(
      solicitarFoliosAlSii(
        { rutEmpresa: '78467868-7', tipoDte: 39, cantidad: 2 },
        CREDENCIALES,
        AmbienteSii.CERTIFICACION,
        transporte,
      ),
    ).rejects.toThrow(/certificado/);
  });

  describe('el primer timbraje de un tipo de documento', () => {
    // La página REAL que el SII le mostró a don Claudio el 13-09-2026 al pedir
    // sus primeros folios de boleta. Dice "Disponible 0, Máximo Autorizado 0" y
    // se lee como un rechazo, pero es un formulario: pide confirmar con qué
    // folio empezar, porque no hay timbraje anterior desde donde seguir. Así
    // se había leído mal, la tarde anterior, el mismo caso con las notas de
    // crédito de GESTIO.
    const PRIMER_TIMBRAJE = `
      <form name="form1" method="post" action="/cvc_cgi/dte/of_confirma_folio" onSubmit="return validaconfirma()">
      <b>Timbraje Solicitado:</b>
      Cantidad Solicitada 10  Disponible 0  Máximo Autorizado 0
      <input name="NOMUSU" type="hidden" value="CLAUDIO OCIEL ESCOBAR CAAMANO">
      <b>Ingrese Folio Inicial</b>
      <input name="FOLIO_INICIAL" type="text" value=1 size=8 maxlength=8>
      <b>Timbraje Anterior:</b>
      <INPUT NAME="CON_CREDITO" TYPE=HIDDEN value="0">
      <INPUT NAME="CON_AJUSTE" TYPE=HIDDEN value="0">
      No registra timbraje anterior.
      <input name="RUT_EMP" type="hidden" value="10932507">
      <input name="DV_EMP" type="hidden" value="4">
      <input name="COD_DOCTO" type="hidden" value="39">
      <input name="CANT_DOCTOS" type="hidden" value="10">
      <br><input name="ACEPTAR" type="submit" value="Confirmar Folio Inicial">
      </form>`;

    /** Un SII que la primera vez pide el folio inicial y la segunda confirma el rango. */
    function siiDeUnContribuyenteNuevo(): { transporte: TransporteDelSii; pedidos: PeticionAlSii[] } {
      const pedidos: PeticionAlSii[] = [];
      let confirmaciones = 0;
      const transporte: TransporteDelSii = (peticion) => {
        pedidos.push(peticion);
        const url = peticion.url;
        let cuerpo = '';
        if (url.includes('CAutInicio')) cuerpo = '<html>entró</html>';
        else if (url.includes('of_solicita_folios_dcto')) cuerpo = ELEGIR_DOCUMENTO;
        else if (url.includes('of_confirma_folio')) cuerpo = ++confirmaciones === 1 ? PRIMER_TIMBRAJE : CONFIRMAR;
        else if (url.includes('of_genera_folio')) cuerpo = BAJAR;
        else if (url.includes('of_genera_archivo')) cuerpo = CAF;
        return Promise.resolve({
          status: 200,
          cookies: url.includes('CAutInicio') ? ['TOKEN=abc; path=/'] : [],
          cuerpo,
        });
      };
      return { transporte, pedidos };
    }

    it('no lo trata como rechazo: confirma el folio inicial y sigue', async () => {
      const { transporte, pedidos } = siiDeUnContribuyenteNuevo();

      const folios = await solicitarFoliosAlSii(
        { rutEmpresa: '10932507-4', tipoDte: 39, cantidad: 10 },
        CREDENCIALES,
        AmbienteSii.CERTIFICACION,
        transporte,
      );

      expect(folios.xmlCaf).toBe(CAF);
      expect(pedidos.map((p) => p.url.split('/').pop())).toEqual([
        'CAutInicio.cgi',
        'of_solicita_folios_dcto',
        'of_confirma_folio',
        'of_confirma_folio',
        'of_genera_folio',
        'of_genera_archivo',
      ]);
    });

    it('respeta el folio inicial que propone el SII y aprieta el botón que corresponde', async () => {
      const { transporte, pedidos } = siiDeUnContribuyenteNuevo();

      await solicitarFoliosAlSii(
        { rutEmpresa: '10932507-4', tipoDte: 39, cantidad: 10 },
        CREDENCIALES,
        AmbienteSii.CERTIFICACION,
        transporte,
      );

      const segundaConfirmacion = pedidos.filter((p) => p.url.includes('of_confirma_folio'))[1];
      expect(segundaConfirmacion.cuerpo).toContain('FOLIO_INICIAL=1');
      expect(segundaConfirmacion.cuerpo).toContain('ACEPTAR=Confirmar%20Folio%20Inicial');
    });

    it('lee los valores que el SII escribe sin comillas', () => {
      // `value=1` sin comillas, en la misma página que trae `value="10"`. Leer
      // solo las comillas dejaba afuera el folio inicial y el paso se saltaba
      // sin decir nada: el pedido terminaba en un "rechazo" que no existía.
      const campos = camposDelFormulario(PRIMER_TIMBRAJE, 'of_confirma_folio')!;

      expect(campos.FOLIO_INICIAL).toBe('1');
      expect(campos.CANT_DOCTOS).toBe('10');
      expect(campos.CON_CREDITO).toBe('0');
    });
  });

  it('certificación y producción son servidores distintos', () => {
    expect(servidorDeFolios(AmbienteSii.CERTIFICACION)).toBe('https://maullin.sii.cl');
    expect(servidorDeFolios(AmbienteSii.PRODUCCION)).toBe('https://palena.sii.cl');
  });

  it('el botón de enviar no se arrastra de una pantalla a la otra', () => {
    const campos = camposDelFormulario(CONFIRMAR, 'of_genera_folio')!;

    // Cada pantalla tiene su propio texto en el botón. Arrastrar el anterior
    // manda "Obtener Folios" donde el SII espera "AQUI".
    expect(campos.ACEPTAR).toBeUndefined();
    expect(campos.FOLIO_INI).toBe('43');
  });

  it('el formulario que no está se lee como un no', () => {
    expect(camposDelFormulario('<html>nada</html>', 'of_genera_folio')).toBeNull();
  });

  it('el motivo llega entero, sin el relleno que traen todas las pantallas', () => {
    // Esta es la negativa REAL que el SII dio el 11-09-2026 al pedir folios de
    // factura para GESTIO. Sin sacarle el relleno, el motivo quedaba cortado
    // justo antes de decir qué falta, que es lo único que importa.
    const negativaDeVerdad = `<html><body>
      SOLICITUD DE TIMBRAJE ELECTRONICO DE DOCUMENTOS
      En esta p&aacute;gina podr&aacute; solicitar rangos de numeraci&oacute;n para utilizar en los
      Documentos Tributarios Electr&oacute;nicos autorizados para los contribuyentes.
      No ha sido posible completar su solicitud. Esto debido a que Usted no puede emitir
      este tipo de documento tributario electr&oacute;nico, puesto que no cuenta con
      verificaci&oacute;n positiva de actividades.
      </body></html>`;

    expect(motivoDeLaPagina(negativaDeVerdad)).toBe(
      'No ha sido posible completar su solicitud. Esto debido a que Usted no puede emitir ' +
        'este tipo de documento tributario electrónico, puesto que no cuenta con ' +
        'verificación positiva de actividades.',
    );
  });

  it('el motivo sale legible aunque el SII lo escriba en HTML con entidades', () => {
    expect(motivoDeLaPagina('<b>Solicitud rechazada:</b> a&ntilde;o no v&aacute;lido')).toBe(
      'Solicitud rechazada: año no válido',
    );
  });

  /**
   * EL SII QUE NO CONTESTA (29-11-2026). Acepta el pedido y se queda mudo. Sin
   * tope de espera, el pedido quedaba colgado para siempre, y con él el pedido
   * automático de todos los negocios.
   */
  describe('el transporte de verdad', () => {
    // El módulo de Node, el mismo objeto que lee `folios-sii`.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const https = require('node:https') as typeof import('node:https');

    afterEach(() => jest.restoreAllMocks());

    /** Un pedido HTTPS que sale y nunca recibe respuesta. */
    function siiMudo() {
      const pedido = Object.assign(new EventEmitter(), { write: jest.fn(), end: jest.fn(), destroy: jest.fn() });
      jest.spyOn(https, 'request').mockReturnValue(pedido as unknown as ClientRequest);
      return pedido;
    }

    it('si el SII no contesta, se suelta al tiempo límite con un error y corta la conexión', async () => {
      const pedido = siiMudo();
      const inicio = Date.now();

      await expect(porHttps({ url: 'https://palena.sii.cl/cvc_cgi/dte/of_solicita_folios' }, CREDENCIALES, 200)).rejects.toThrow(
        'el SII no contestó',
      );

      expect(Date.now() - inicio).toBeLessThan(2000);
      expect(pedido.destroy).toHaveBeenCalled();
    });

    it('espera un minuto por pantalla, lo mismo que el envío', () => {
      expect(ESPERA_MAXIMA_POR_PANTALLA_MS).toBe(60_000);
    });
  });
});
