import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { EmisorPropioDteAdapter } from './emisor-propio-dte.adapter';
import * as autenticacion from './propio/autenticacion-factura-sii';
import * as certificado from './propio/credenciales-del-certificado';
import { respuestaDelSii } from './propio/estado-del-documento-sii.doble';

/**
 * #43, F4.3 del ciclo fiscal del 01-12: una factura de un sobre con resultado
 * mezclado quedaba "esperando al SII" para siempre, porque la consulta por
 * documento contestaba "en proceso" a todo lo que no fuera boleta. Ahora le
 * pregunta al SII por esa factura (QueryEstDte). El SII es un doble.
 */
describe('El canal propio consulta una factura de un sobre mezclado', () => {
  const XML =
    '<DTE><Documento><Encabezado><IdDoc><FchEmis>2026-11-28</FchEmis></IdDoc><Receptor><RUTRecep>76543210-K</RUTRecep>' +
    '</Receptor><Totales><MntTotal>11900</MntTotal></Totales></Encabezado></Documento></DTE>';
  const firma = { pfx: Buffer.from('pfx'), password: 'x', rutTitular: '21491046-2' };
  let cuerpos: string[];

  function facturaEnviada(): DocumentoTributario {
    const dte = DocumentoTributario.crear({
      tipoDte: TipoDte.FACTURA,
      documentoOrigenId: UniqueEntityId.crear(),
      datosOrigen: { emisor: { rut: '78467868-7' } } as never,
    });
    dte.timbrar(Folio.crear(1001));
    dte.registrarXmlFirmado(XML);
    dte.marcarEnviado(TrackId.crear('1234567890'), UniqueEntityId.crear());
    return dte;
  }

  function elSiiContesta(estado: string): void {
    jest.spyOn(global, 'fetch').mockImplementation(((_url: string, init: RequestInit) => {
      cuerpos.push(init.body as string);
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => null },
        arrayBuffer: () => Promise.resolve(Buffer.from(respuestaDelSii(estado), 'utf8')),
      });
    }) as unknown as typeof fetch);
  }

  const adapter = new EmisorPropioDteAdapter({ actual: () => AmbienteSii.CERTIFICACION });

  beforeEach(() => {
    cuerpos = [];
    jest.spyOn(certificado, 'credencialesParaFirmar').mockReturnValue({} as never);
    jest.spyOn(autenticacion, 'obtenerTokenDeFactura').mockResolvedValue('TOKEN');
  });

  afterEach(() => jest.restoreAllMocks());

  it('la que el SII no recibió queda rechazada, no esperando para siempre', async () => {
    elSiiContesta('FAU');

    const veredicto = await adapter.consultarEstadoDte(facturaEnviada(), firma);

    expect(veredicto.codigo).toBe('rechazado');
    expect(cuerpos[0]).toContain('<FolioDte>1001</FolioDte>');
    expect(cuerpos[0]).toContain('<FechaEmisionDte>28112026</FechaEmisionDte>');
  });

  it('la que el SII tiene queda aceptada', async () => {
    elSiiContesta('DOK');

    expect((await adapter.consultarEstadoDte(facturaEnviada(), firma)).codigo).toBe('aceptado');
  });

  it('si la consulta se cae, se vuelve a preguntar después', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }));

    expect((await adapter.consultarEstadoDte(facturaEnviada(), firma)).codigo).toBe('en_proceso');
  });
});
