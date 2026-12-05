import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { EmitirDteParaVentaUseCase } from './emitir-dte-para-venta.use-case';
import { CafRepository } from '../../domain/repositories/caf.repository';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { EventPublisher } from '@shared/application/event-publisher';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { Caf } from '../../domain/entities/caf.entity';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';

import { EstadoDte } from '../../domain/value-objects/estado-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { DatosDteOrigen, EmisorFiscal } from '../../domain/datos-dte-origen';
import { SinCafVigenteException, ReferenciaDteNoResueltaException, DatosEmisorInvalidosException } from '../../fiscal.exceptions';

/**
 * Track G1: este use case quedó descolapsado a la parte SÍNCRONA (reservar
 * folio + timbrar + persistir). Ya NO envía el sobre ni consulta el
 * veredicto — eso lo hacen `EnviarSobresPendientesUseCase` y
 * `ConsultarVeredictosPendientesUseCase` (crons aparte, ver
 * `fiscal-crons.service.ts` y sus propios specs/verificación). Este spec ya
 * no mockea `EmisorDtePort`/`AlmacenFirmaPort`/`CertificadoRepository` porque
 * el use case no los necesita más.
 */
describe('EmitirDteParaVentaUseCase', () => {
  let useCase: EmitirDteParaVentaUseCase;
  let cafRepository: jest.Mocked<CafRepository>;
  let documentoRepository: jest.Mocked<DocumentoTributarioRepository>;
  let eventPublisher: jest.Mocked<EventPublisher>;
  let datosEmisorPort: jest.Mocked<DatosEmisorPort>;

  const hoy = new Date(2026, 5, 20);

  beforeEach(() => {
    cafRepository = {
      cafVigentePara: jest.fn(),
      guardar: jest.fn(),
      asignarFolioAtomico: jest.fn(),
    } as any;

    documentoRepository = {
      buscarPorOrigen: jest.fn(),
      buscarPorId: jest.fn(),
      pendientesDeEnvio: jest.fn(),
      guardar: jest.fn(),
      timbrarYGuardarAtomico: jest.fn(),
    } as any;

    eventPublisher = {
      publish: jest.fn(),
    } as any;

    datosEmisorPort = {
      obtenerEmisor: jest.fn().mockResolvedValue({ rut: '76123456-7', razonSocial: 'Test' }),
    };

    useCase = new EmitirDteParaVentaUseCase(cafRepository, documentoRepository, eventPublisher, datosEmisorPort);
  });

  it('debe retornar el DTE ya emitido si existe (idempotencia)', async () => {
    const dteExistente = DocumentoTributario.desdePersistencia({
      tipoDte: TipoDte.FACTURA,
      datosOrigen: {} as any, documentoOrigenId: UniqueEntityId.desde('venta-123'),
      estado: EstadoDte.ACEPTADO,
      folio: Folio.crear(123),
      timbradoEn: null,
      trackId: null,
      sobreId: null,
      xmlFirmado: null,
    }, UniqueEntityId.desde('dte-123'));

    documentoRepository.buscarPorOrigen.mockResolvedValue(dteExistente);

    const result = await useCase.execute({
      datosOrigen: {} as any, documentoOrigenId: 'venta-123',
      tipoDteCodigo: 33,
      hoy,
    });

    expect(result.dteId).toBe('dte-123');
    expect(result.folio).toBe(123);
    expect(cafRepository.cafVigentePara).not.toHaveBeenCalled();
  });

  it('debe lanzar SinCafVigenteException si no hay CAF disponible', async () => {
    documentoRepository.buscarPorOrigen.mockResolvedValue(null);
    cafRepository.cafVigentePara.mockResolvedValue(null);

    await expect(
      useCase.execute({ datosOrigen: {} as any, documentoOrigenId: 'venta-123', tipoDteCodigo: 33, hoy })
    ).rejects.toThrow(SinCafVigenteException);
  });

  it('debe timbrar el DTE (reservar folio + persistir) y publicar los eventos, SIN enviar ni consultar veredicto', async () => {
    documentoRepository.buscarPorOrigen.mockResolvedValue(null);

    const cafVigente = Caf.crear({
      tipoDte: TipoDte.FACTURA,
      ambiente: AmbienteSii.CERTIFICACION,
      rango: RangoFolios.crear(100, 200),
      archivo: ArchivoCaf.crear({ contenidoXml: '<xml></xml>' }),
      fechaAutorizacion: new Date(2026, 0, 1),
    });
    cafRepository.cafVigentePara.mockResolvedValue(cafVigente);
    // Track F5: la asignación del folio y el guardado del documento van juntos
    // en `timbrarYGuardarAtomico` (una sola transacción en el adapter real,
    // para que un crash en el medio no queme el folio). El mock replica lo que
    // hace el adapter: asigna sobre la MISMA instancia del CAF (para que
    // pullDomainEvents() encuentre el evento `caf.folio_asignado`) y timbra el
    // documento antes de "guardarlo".
    documentoRepository.timbrarYGuardarAtomico.mockImplementation(
      async (documento: any, _tipoDte: unknown, hoyParam: Date) => {
        const folio = cafVigente.asignarSiguienteFolio(hoyParam);
        documento.timbrar(folio, hoyParam);
        return { caf: cafVigente, folio };
      },
    );

    const result = await useCase.execute({
      datosOrigen: {} as any, documentoOrigenId: 'venta-123',
      tipoDteCodigo: 33,
      hoy,
    });

    expect(result.folio).toBe(100);
    expect(result.estado).toBe('timbrado');
    expect(result.trackId).toBe(''); // todavía no se envió — eso es un cron aparte (G1)
    expect(documentoRepository.timbrarYGuardarAtomico).toHaveBeenCalled();
    expect(eventPublisher.publish).toHaveBeenCalled();
  });

  /**
   * F3.2 del ciclo fiscal (01-12-2026): con más de 4 actividades económicas el
   * SII rechaza toda factura, nota y guía. Se frena antes de tomar el folio;
   * la boleta, que no las lleva, sigue saliendo.
   */
  describe('el emisor con más actividades de las que acepta el SII', () => {
    const CINCO = [471100, 472101, 561000, 463011, 479100];
    const emisor: EmisorFiscal = {
      rut: '76123456-7',
      razonSocial: 'Test',
      giro: 'Almacén',
      actividadEconomica: CINCO,
      direccionOrigen: 'Av. Siempre Viva 742',
      comunaOrigen: 'Santiago',
      fechaResolucion: '2026-01-15',
      numeroResolucion: 80,
      codigoSucursalSii: null,
    };
    const datosOrigen = (): DatosDteOrigen => ({ receptor: {}, detalles: [] }) as unknown as DatosDteOrigen;

    beforeEach(() => {
      documentoRepository.buscarPorOrigen.mockResolvedValue(null);
      const caf = Caf.crear({
        tipoDte: TipoDte.FACTURA,
        ambiente: AmbienteSii.CERTIFICACION,
        rango: RangoFolios.crear(100, 200),
        archivo: ArchivoCaf.crear({ contenidoXml: '<xml></xml>' }),
        fechaAutorizacion: new Date(2026, 0, 1),
      });
      cafRepository.cafVigentePara.mockResolvedValue(caf);
      documentoRepository.timbrarYGuardarAtomico.mockImplementation((documento: DocumentoTributario, _t: TipoDte, h: Date) => {
        const folio = caf.asignarSiguienteFolio(h);
        documento.timbrar(folio, h);
        return Promise.resolve({ caf, folio });
      });
      datosEmisorPort.obtenerEmisor.mockResolvedValue(emisor);
    });

    it.each([33, 34, 61, 56, 52])('no timbra el tipo %i ni toma folio', async (tipoDteCodigo) => {
      await expect(
        useCase.execute({ datosOrigen: datosOrigen(), documentoOrigenId: 'venta-123', tipoDteCodigo, hoy }),
      ).rejects.toThrow(DatosEmisorInvalidosException);
      expect(documentoRepository.timbrarYGuardarAtomico.mock.calls).toHaveLength(0);
    });

    it('la boleta sale igual', async () => {
      await useCase.execute({ datosOrigen: datosOrigen(), documentoOrigenId: 'venta-123', tipoDteCodigo: 39, hoy });
      expect(documentoRepository.timbrarYGuardarAtomico.mock.calls).toHaveLength(1);
    });
  });

  it('debe lanzar ReferenciaDteNoResueltaException si el DTE referenciado no está aceptado o no tiene folio', async () => {
    documentoRepository.buscarPorOrigen.mockResolvedValueOnce(null); // el propio (yaEmitido)
    documentoRepository.buscarPorOrigen.mockResolvedValueOnce(null); // el original (no encontrado)

    await expect(
      useCase.execute({
        datosOrigen: { referencia: {} } as any,
        documentoOrigenId: 'nc-123',
        documentoReferenciaId: 'venta-123',
        tipoDteCodigo: 61,
        hoy,
      })
    ).rejects.toThrow(ReferenciaDteNoResueltaException);
  });
});
