import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import {
  generarComprobante80mm,
  type DatosComprobantePdf,
} from '@shared/infrastructure/pdf/comprobante-80mm.pdf';
import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { CrearComprobanteBorradorUseCase } from './crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from './emitir-comprobante.use-case';
import { ObtenerPdfComprobanteUseCase } from './obtener-pdf-comprobante.use-case';

/**
 * El generador del PDF se reemplaza para poder mirar CON QUÉ DATOS se lo llama:
 * lo que este caso de uso decide es de dónde sale cada dato del papel, y lo que
 * el papel hace con ellos ya se prueba en `comprobante-80mm.pdf.spec.ts`.
 */
jest.mock('@shared/infrastructure/pdf/comprobante-80mm.pdf', () => ({
  generarComprobante80mm: jest.fn(() => Promise.resolve(Buffer.from('%PDF-de-mentira'))),
}));

const generador = jest.mocked(generarComprobante80mm);

/**
 * DE QUÉ RELOJ SE CUELGA EL PAPEL.
 *
 * Fiscal le asigna el folio al documento cuando la venta se emite, y con ese
 * número sale la boleta impresa. La venta en cambio recién guarda `folio`
 * cuando llega el veredicto del SII, media hora después o más (ventana de
 * sobre más la primera consulta). En todo ese rato el papel existe, el cliente
 * se lo lleva y el comerciante lo manda por WhatsApp.
 */
describe('El PDF del comprobante', () => {
  const NEGOCIO = {
    consultar: () =>
      Promise.resolve({
        nombreFantasia: 'Minimarket Don Claudio',
        direccion: null,
        telefono: null,
        mensajePie: null,
      }),
  };
  const EMISOR = { consultar: () => Promise.resolve(null) };
  const DOCUMENTO_RECIEN_EMITIDO = {
    tipoDte: 39,
    folio: 90063,
    url: 'https://higestio.com/boleta/3f8d2a1c-0000-4000-8000-abcdef123456',
    ted: '<TED version="1.0">el timbre</TED>',
  };

  let comprobantes: InMemoryComprobanteVentaRepository;

  beforeEach(() => {
    comprobantes = new InMemoryComprobanteVentaRepository();
    generador.mockClear();
  });

  /** Una boleta emitida de verdad: sin veredicto del SII todavía, o sea sin `folio`. */
  const PAN = [{ descripcion: 'Pan', cantidad: 2, precioUnitario: 1000, tasaIva: '19' }];

  const emitirBoleta = async (lineas: unknown[] = PAN) => {
    const { id } = await new CrearComprobanteBorradorUseCase(comprobantes).execute({
      tipoDocumento: 'boleta',
      clienteId: 'cliente-1',
      fecha: new Date('2026-09-16T12:00:00'),
      lineas: lineas as never,
    });
    await new EmitirComprobanteUseCase(comprobantes, new InMemoryEventPublisher(), {
      consultar: jest.fn().mockResolvedValue(null),
    }).execute({ documentoId: id });
    return id;
  };

  const papelDe = async (documento: unknown, lineas?: unknown[]): Promise<DatosComprobantePdf> => {
    const id = await emitirBoleta(lineas);
    await new ObtenerPdfComprobanteUseCase(comprobantes, EMISOR, NEGOCIO, {
      paraComprobante: () => Promise.resolve(documento),
    } as never).execute(id);
    return generador.mock.calls[0][0];
  };

  /**
   * EL PAPEL DE LOS PRIMEROS 40 MINUTOS. Con el folio de la venta, este papel
   * salía sin número, sin timbre y diciendo "Comprobante de cortesía" mientras
   * el ticket del mesón de la MISMA venta ya decía "BOLETA ELECTRÓNICA N° 90063".
   */
  it('LLEVA EL FOLIO DEL DOCUMENTO desde que se emite, sin esperar el veredicto del SII', async () => {
    const papel = await papelDe(DOCUMENTO_RECIEN_EMITIDO);

    expect(papel.folio).toBe(90063);
  });

  it('el folio y el nombre del documento salen del mismo lado, así que no se contradicen', async () => {
    const papel = await papelDe(DOCUMENTO_RECIEN_EMITIDO);

    // Con los dos juntos el papel se titula "BOLETA ELECTRÓNICA N° 90063" y
    // lleva la leyenda del SII; con el folio en null se titulaba igual pero se
    // declaraba de cortesía dos renglones más abajo.
    expect(papel.tipoDte).toBe(39);
    expect(papel.folio).toBe(90063);
    expect(papel.timbreTed).toBe(DOCUMENTO_RECIEN_EMITIDO.ted);
    expect(papel.urlConsulta).toBe(DOCUMENTO_RECIEN_EMITIDO.url);
  });

  /**
   * El comprobante interno no genera DTE por definición: ahí no hay folio en
   * ninguna parte y el papel tiene que decir que no es una boleta.
   */
  it('la dirección del papel es la del documento, que es la del local que vendió (24-10-2026)', async () => {
    const emisor = {
      consultar: () =>
        Promise.resolve({ razonSocial: 'X SPA', rut: '76086428-5', giro: 'MINIMARKET', direccion: 'BARROS ARANA 1068', comuna: 'CONCEPCION' }),
    };
    const id = await emitirBoleta();
    await new ObtenerPdfComprobanteUseCase(comprobantes, emisor, NEGOCIO, {
      paraComprobante: () =>
        Promise.resolve({ ...DOCUMENTO_RECIEN_EMITIDO, origen: { direccion: 'AV. COSTANERA 450', comuna: 'TALCAHUANO' } }),
    }).execute(id);
    expect(generador.mock.calls[0][0].emisor).toMatchObject({ direccion: 'AV. COSTANERA 450', comuna: 'TALCAHUANO', rut: '76086428-5' });

    generador.mockClear();
    await new ObtenerPdfComprobanteUseCase(comprobantes, emisor, NEGOCIO, {
      paraComprobante: () => Promise.resolve(null),
    }).execute(id);
    expect(generador.mock.calls[0][0].emisor).toMatchObject({ direccion: 'BARROS ARANA 1068', comuna: 'CONCEPCION' });
  });

  it('sin documento no inventa folio: el comprobante interno no tiene ninguno', async () => {
    const papel = await papelDe(null);

    expect(papel.folio).toBeNull();
    expect(papel.tipoDte).toBeNull();
    expect(papel.timbreTed).toBeNull();
    expect(papel.urlConsulta).toBeNull();
  });

  /**
   * UN DOCUMENTO RECHAZADO conserva su folio guardado, pero el adapter no lo
   * entrega (ver `FiscalConsultaPublicaAdapter`): el papel no puede declararse
   * representación impresa de algo que el SII rebotó.
   */
  it('si el documento no entrega folio, el papel no se declara documento', async () => {
    const papel = await papelDe({ ...DOCUMENTO_RECIEN_EMITIDO, folio: null });

    expect(papel.folio).toBeNull();
  });

  /**
   * LA REBAJA VA AL PAPEL. El ticket del mostrador la imprime; el PDF que se
   * manda por WhatsApp la omitía, y "2 x $2.490" con un total de $3.980 no
   * cuadraba a la vista.
   */
  it('lleva la rebaja de cada línea, igual que el ticket del mostrador', async () => {
    const papel = await papelDe(DOCUMENTO_RECIEN_EMITIDO, [
      { descripcion: 'Jamón', cantidad: 2, precioUnitarioBruto: 2490, tasaIva: '19', descuento: 1000 },
    ]);

    expect(papel.lineas[0]).toMatchObject({ precioUnitario: 2490, descuento: 1000, total: 3980 });
  });
  it('la factura lleva al cliente: RUT, razón social, giro y dirección; la boleta no', async () => {
    const { id } = await new CrearComprobanteBorradorUseCase(comprobantes).execute({
      tipoDocumento: 'factura',
      clienteId: 'cliente-1',
      fecha: new Date('2026-09-16T12:00:00'),
      lineas: PAN,
    });
    await new EmitirComprobanteUseCase(comprobantes, new InMemoryEventPublisher(), {
      consultar: jest.fn().mockResolvedValue({
        rut: '76543210-3',
        razonSocial: 'Distribuidora del Sur Ltda',
        giro: 'Venta al por mayor',
        direccion: 'Los Aromos 123',
        comuna: 'Concepción',
        ciudad: 'Concepción',
      }),
    }).execute({ documentoId: id });

    await new ObtenerPdfComprobanteUseCase(comprobantes, EMISOR, NEGOCIO, {
      paraComprobante: () => Promise.resolve({ ...DOCUMENTO_RECIEN_EMITIDO, tipoDte: 33 }),
    }).execute(id);

    expect(generador.mock.calls[0][0].receptor).toEqual({
      rut: '76543210-3',
      razonSocial: 'Distribuidora del Sur Ltda',
      giro: 'Venta al por mayor',
      direccion: 'Los Aromos 123',
      comuna: 'Concepción',
    });

    generador.mockClear();
    expect((await papelDe(DOCUMENTO_RECIEN_EMITIDO)).receptor).toBeNull();
  });
});
