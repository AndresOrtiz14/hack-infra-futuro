import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { EnvioRechazadoPorElSiiException } from '../../fiscal.exceptions';
import { SimpleApiDteAdapter } from './simple-api-dte.adapter';
import { SimpleApiConfig } from './simple-api.config';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { Caf } from '../../domain/entities/caf.entity';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DatosDteOrigen } from '../../domain/datos-dte-origen';

describe('SimpleApiDteAdapter', () => {
  let fetchMock: jest.Mock;
  let config: SimpleApiConfig;

  const CREDENCIALES = { rutTitular: '11111111-1', pfx: Buffer.from('pfx'), password: 'clave' };
  const REFERENCIA_SOBRE = { trackId: TrackId.crear('TRK-1'), esBoleta: true, rutEmisor: '76123456-0' };

  const DATOS_ORIGEN: DatosDteOrigen = {
    emisor: {
      rut: '76123456-0',
      razonSocial: 'El Trago SpA',
      giro: 'Abarrotes',
      actividadEconomica: [471100],
      direccionOrigen: 'Av. Siempre Viva 123',
      comunaOrigen: 'Concepción',
      fechaResolucion: '2026-01-01',
      numeroResolucion: 0,
      codigoSucursalSii: null,
    },
    fechaEmision: new Date('2026-07-10T15:30:00.000Z'),
    formaPago: 1,
    receptor: {
      rut: '66666666-6',
      razonSocial: null,
      giro: null,
      direccion: null,
      comuna: null,
      ciudad: null,
    },
    totales: { neto: 2000, exento: 0, iva: 380, total: 2380 },
    detalles: [
      { numeroLinea: 1, nombre: 'Pan', cantidad: 2, precioUnitario: 1000, monto: 2000, exenta: false, unidadMedida: 'un' },
    ],
    referencia: null,
  };

  function crearDte(folio = 42): DocumentoTributario {
    const dte = DocumentoTributario.crear({
      tipoDte: TipoDte.BOLETA,
      documentoOrigenId: UniqueEntityId.crear(),
      datosOrigen: DATOS_ORIGEN,
    });
    dte.timbrar(Folio.crear(folio));
    return dte;
  }

  function crearCaf(): Caf {
    return Caf.crear({
      tipoDte: TipoDte.BOLETA,
      ambiente: AmbienteSii.CERTIFICACION,
      rango: RangoFolios.crear(1, 100),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>contrato-g2</AUTORIZACION>' }),
      fechaAutorizacion: new Date('2026-01-01'),
    });
  }

  beforeEach(() => {
    fetchMock = jest.fn();
    (global as any).fetch = fetchMock;
    process.env.SIMPLEAPI_URL = 'https://api.simpleapi.cl/api/v1';
    process.env.SIMPLEAPI_SERVICIOS_URL = 'https://servicios.simpleapi.cl/api';
    process.env.SIMPLEAPI_KEY = 'test-key';
    process.env.SIMPLEAPI_AMBIENTE = '0';
    config = new SimpleApiConfig();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete (global as any).fetch;
  });

  it('generarDte llama a dte/generar y devuelve el XML firmado', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      text: async () => '<xmlFirmado>1</xmlFirmado>',
    });

    const adapter = new SimpleApiDteAdapter(config);
    const xml = await adapter.generarDte(crearDte(), crearCaf(), CREDENCIALES);

    expect(xml).toBe('<xmlFirmado>1</xmlFirmado>');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('/dte/generar');
  });

  it('generarDte arma la Referencia cuando el DTE es una NC/ND', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, text: async () => '<xml/>' });

    const datosConReferencia: DatosDteOrigen = {
      ...DATOS_ORIGEN,
      referencia: {
        tipoDocumento: 'boleta',
        numero: 10,
        fecha: new Date('2026-06-01T12:00:00-04:00'),
        motivo: 'Devolución',
        codigoReferencia: 1,
        folioReferencia: 7,
        tipoDteReferencia: 39,
      },
    };
    const dte = DocumentoTributario.crear({
      tipoDte: TipoDte.NOTA_CREDITO,
      documentoOrigenId: UniqueEntityId.crear(),
      datosOrigen: datosConReferencia,
    });
    dte.timbrar(Folio.crear(5));

    const adapter = new SimpleApiDteAdapter(config);
    await adapter.generarDte(dte, crearCaf(), CREDENCIALES);

    const body: FormData = fetchMock.mock.calls[0][1].body;
    const input = JSON.parse(body.get('input') as string);

    expect(input.Documento.Referencias).toEqual([
      {
        Numero: 1,
        TipoDocumento: '39',
        FolioReferencia: 7,
        FechaDocumentoReferencia: '2026-06-01',
        CodigoReferencia: 1,
        RazonReferencia: 'Devolución',
      },
    ]);
  });

  /**
   * EL MOTIVO QUE DA EL SII ES LA MITAD ÚTIL DEL ERROR.
   *
   * Antes el mensaje decía "Error en dte/generar: 500 - ..." y salía como 500
   * genérico, así que el dueño leía "Error interno del servidor" y el motivo se
   * quedaba en los logs. Este test fija lo contrario: que el texto del SII
   * llegue al mensaje, y que la excepción sea de dominio para que el filtro no
   * la esconda.
   */
  it('cuando el SII rechaza, su motivo viaja en el error y no se queda en el log', async () => {
    const motivoDelSii = 'El rut del emisor no coincide con el del certificado.';
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ mensaje: motivoDelSii }),
    });

    const adapter = new SimpleApiDteAdapter(config);

    const error = await adapter.generarDte(crearDte(), crearCaf(), CREDENCIALES).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(EnvioRechazadoPorElSiiException);
    expect((error as Error).message).toContain(motivoDelSii);
  });

  it('enviarSobre adjunta TODOS los XML del lote y hace envio/generar + envio/enviar (2 llamadas)', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, text: async () => '<sobre/>' });
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ trackId: 'TRK-9', ok: true }) });

    const adapter = new SimpleApiDteAdapter(config);
    const documentos = [
      { dte: crearDte(1), xmlFirmado: '<dte>1</dte>' },
      { dte: crearDte(2), xmlFirmado: '<dte>2</dte>' },
      { dte: crearDte(3), xmlFirmado: '<dte>3</dte>' },
    ];
    const { trackId } = await adapter.enviarSobre(documentos, true, CREDENCIALES);

    expect(trackId.valor).toBe('TRK-9');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain('/envio/generar');
    expect(fetchMock.mock.calls[1][0]).toContain('/envio/enviar');

    // El sobre lleva el certificado + un archivo por DTE (files2, files3, files4)
    const bodySobre: FormData = fetchMock.mock.calls[0][1].body;
    expect(bodySobre.get('files')).not.toBeNull();
    expect(bodySobre.get('files2')).not.toBeNull();
    expect(bodySobre.get('files3')).not.toBeNull();
    expect(bodySobre.get('files4')).not.toBeNull();

    // Tipo 2 = EnvioBOLETA
    const inputEnviar = JSON.parse((fetchMock.mock.calls[1][1].body as FormData).get('input') as string);
    expect(inputEnviar.Tipo).toBe(2);
  });

  it('enviarSobre con esBoleta=false manda Tipo 1 (EnvioDTE)', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, text: async () => '<sobre/>' });
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ trackId: 'TRK-8', ok: true }) });

    const adapter = new SimpleApiDteAdapter(config);
    await adapter.enviarSobre([{ dte: crearDte(), xmlFirmado: '<dte/>' }], false, CREDENCIALES);

    const inputEnviar = JSON.parse((fetchMock.mock.calls[1][1].body as FormData).get('input') as string);
    expect(inputEnviar.Tipo).toBe(1);
  });

  it('consultarEstadoSobre mapea los contadores del envío', async () => {
    const adapter = new SimpleApiDteAdapter(config);

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ estados: [{ cantidadAceptados: 5 }], estado: 'SOK', glosa: 'OK' }) });
    let r = await adapter.consultarEstadoSobre(REFERENCIA_SOBRE, CREDENCIALES);
    expect(r.codigo).toBe('aceptado');
    expect(r.aceptados).toBe(5);

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ estados: [{ cantidadRechazados: 3 }], estado: 'RCH', glosa: 'Mal' }) });
    r = await adapter.consultarEstadoSobre(REFERENCIA_SOBRE, CREDENCIALES);
    expect(r.codigo).toBe('rechazado');
    expect(r.rechazados).toBe(3);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ estados: [{ cantidadAceptados: 4, cantidadRechazados: 1 }], estado: 'EPR', glosa: 'Mixto' }),
    });
    r = await adapter.consultarEstadoSobre(REFERENCIA_SOBRE, CREDENCIALES);
    expect(r.codigo).toBe('mixto');
    expect(r.aceptados).toBe(4);
    expect(r.rechazados).toBe(1);

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ estados: [{ cantidadReparos: 2 }], estado: 'EPR', glosa: 'Reparos' }) });
    r = await adapter.consultarEstadoSobre(REFERENCIA_SOBRE, CREDENCIALES);
    expect(r.codigo).toBe('mixto');
    expect(r.reparos).toBe(2);

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ estado: 'EN_TRAMITE' }) });
    r = await adapter.consultarEstadoSobre(REFERENCIA_SOBRE, CREDENCIALES);
    expect(r.codigo).toBe('en_proceso');
  });

  it('consultarEstadoSobre degrada a en_proceso ante error HTTP (se reintenta después)', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, text: async () => 'Boom' });

    const adapter = new SimpleApiDteAdapter(config);
    const r = await adapter.consultarEstadoSobre(REFERENCIA_SOBRE, CREDENCIALES);
    expect(r.codigo).toBe('en_proceso');
  });

  it('consultarEstadoDte mapea los códigos del SII por documento', async () => {
    const adapter = new SimpleApiDteAdapter(config);
    const dte = crearDte();

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ estado: 'DOK', glosa: 'OK' }) });
    expect((await adapter.consultarEstadoDte(dte, CREDENCIALES)).codigo).toBe('aceptado');

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ estado: 'RLV', glosa: 'Reparo leve' }) });
    expect((await adapter.consultarEstadoDte(dte, CREDENCIALES)).codigo).toBe('aceptado_con_reparos');

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ estado: 'RCH', glosa: 'Rechazado' }) });
    expect((await adapter.consultarEstadoDte(dte, CREDENCIALES)).codigo).toBe('rechazado');

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ estado: '???' }) });
    expect((await adapter.consultarEstadoDte(dte, CREDENCIALES)).codigo).toBe('en_proceso');
  });
});
