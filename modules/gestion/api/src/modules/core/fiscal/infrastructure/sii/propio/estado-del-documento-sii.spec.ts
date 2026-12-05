import {
  construirSobreDeEstadoDelDocumento,
  consultarEstadoDelDocumento,
  datosDelXmlFirmado,
  leerEstadoDelDocumento,
} from './estado-del-documento-sii';
import { CERTIFICACION_FACTURA, PRODUCCION_FACTURA } from './autenticacion-factura-sii';
import { EnvioRechazadoPorElSiiException } from '../../../fiscal.exceptions';
import { respuestaDelSii } from './estado-del-documento-sii.doble';

const FACTURA =
  '<DTE><Documento><Encabezado><IdDoc><TipoDTE>33</TipoDTE><Folio>1001</Folio><FchEmis>2026-11-28</FchEmis></IdDoc>' +
  '<Receptor><RUTRecep>76543210-K</RUTRecep></Receptor><Totales><MntNeto>10000</MntNeto><IVA>1900</IVA>' +
  '<MntTotal>11900</MntTotal></Totales></Encabezado><TED><DD><RR>76543210-K</RR><FE>2026-11-28</FE><MNT>11900</MNT></DD></TED>' +
  '</Documento></DTE>';

const CONSULTA = {
  rutEmpresa: '78467868-7',
  rutConsultante: '21491046-2',
  rutReceptor: '76543210-K',
  tipoDte: 33,
  folio: 1001,
  fechaEmision: '2026-11-28',
  montoTotal: 11900,
};

describe('La consulta por documento (QueryEstDte)', () => {
  it('va al QueryEstDte del mismo servidor que la consulta del envío', () => {
    expect(CERTIFICACION_FACTURA.urlEstadoDelDocumento).toBe('https://maullin.sii.cl/DTEWS/QueryEstDte.jws');
    expect(PRODUCCION_FACTURA.urlEstadoDelDocumento).toBe('https://palena.sii.cl/DTEWS/QueryEstDte.jws');
  });

  it('saca del XML firmado el receptor, la fecha y el monto que recibió el SII', () => {
    expect(datosDelXmlFirmado(FACTURA)).toEqual({ rutReceptor: '76543210-K', fechaEmision: '2026-11-28', montoTotal: 11900 });
    expect(datosDelXmlFirmado('<DTE/>')).toBeNull();
  });

  it('arma getEstDte con los RUT partidos y la fecha en DDMMAAAA', () => {
    const sobre = construirSobreDeEstadoDelDocumento(CONSULTA, 'TOKEN');

    expect(sobre).toContain('<def:getEstDte>');
    expect(sobre).toContain('<RutConsultante>21491046</RutConsultante><DvConsultante>2</DvConsultante>');
    expect(sobre).toContain('<RutCompania>78467868</RutCompania><DvCompania>7</DvCompania>');
    expect(sobre).toContain('<RutReceptor>76543210</RutReceptor><DvReceptor>K</DvReceptor>');
    expect(sobre).toContain('<TipoDte>33</TipoDte><FolioDte>1001</FolioDte>');
    expect(sobre).toContain('<FechaEmisionDte>28112026</FechaEmisionDte><MontoDte>11900</MontoDte>');
    expect(sobre).toContain('<Token>TOKEN</Token>');
  });

  it('lee el estado y su glosa del XML que viene adentro del SOAP', () => {
    expect(leerEstadoDelDocumento(respuestaDelSii('FAU', 'Documento No Recibido por el SII'))).toEqual({
      estado: 'FAU',
      glosa: 'Documento No Recibido por el SII',
      codigoDeError: '0',
      glosaDeError: '-',
    });
  });

  it('una respuesta sin ESTADO no se toma por nada', () => {
    expect(() => leerEstadoDelDocumento('<soapenv:Envelope/>')).toThrow(EnvioRechazadoPorElSiiException);
  });

  describe('por el cable', () => {
    afterEach(() => jest.restoreAllMocks());

    it('es un POST SOAP con el token en la cookie, como la consulta del envío', async () => {
      let url = '';
      let init: RequestInit = {};
      jest.spyOn(global, 'fetch').mockImplementation(((u: string, i: RequestInit) => {
        url = u;
        init = i;
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          arrayBuffer: () => Promise.resolve(Buffer.from(respuestaDelSii('DOK'), 'utf8')),
        });
      }) as unknown as typeof fetch);

      const estado = await consultarEstadoDelDocumento(CONSULTA, 'TOKEN', CERTIFICACION_FACTURA);

      expect(estado.estado).toBe('DOK');
      expect(url).toBe('https://maullin.sii.cl/DTEWS/QueryEstDte.jws');
      expect(init.method).toBe('POST');
      expect((init.headers as Record<string, string>).Cookie).toBe('TOKEN=TOKEN');
      expect(init.body as string).toContain('<def:getEstDte>');
    });
  });
});
