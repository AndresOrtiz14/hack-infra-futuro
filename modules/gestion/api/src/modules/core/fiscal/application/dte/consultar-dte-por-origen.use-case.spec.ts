import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { EstadoDte } from '../../domain/value-objects/estado-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { ConsultarDtePorOrigenUseCase } from './consultar-dte-por-origen.use-case';
import { InMemoryFolioAnuladoRepository } from '../../infrastructure/persistence/in-memory/in-memory-folio-anulado.repository';

describe('ConsultarDtePorOrigenUseCase', () => {
  let useCase: ConsultarDtePorOrigenUseCase;
  let documentosRepository: jest.Mocked<DocumentoTributarioRepository>;

  beforeEach(() => {
    documentosRepository = {
      guardar: jest.fn(),
      buscarPorId: jest.fn(),
      buscarPorOrigen: jest.fn(),
      pendientesDeEnvio: jest.fn(), enviadosSinVeredicto: jest.fn(), porSobre: jest.fn(),
      conFolioDelDiaChileno: jest.fn(), timbrarYGuardarAtomico: jest.fn(), reemitirConFolioNuevo: jest.fn(),
      reclamarPendientesDeEnvio: jest.fn(), renovarReclamo: jest.fn(), liberarReclamo: jest.fn(), postergarEnvio: jest.fn(),
      primerFolioUsadoEntre: jest.fn(), timbrarConFolioDeLaCaja: jest.fn(),
    };

    useCase = new ConsultarDtePorOrigenUseCase(documentosRepository);
  });

  it('debe retornar null si no existe el DTE', async () => {
    documentosRepository.buscarPorOrigen.mockResolvedValue(null);

    const result = await useCase.execute('venta-inexistente');

    expect(result).toBeNull();
    expect(documentosRepository.buscarPorOrigen).toHaveBeenCalledWith(
      expect.any(UniqueEntityId)
    );
  });

  it('debe mapear el DTE a DteDTO si existe', async () => {
    const dteExistente = DocumentoTributario.desdePersistencia(
      {
        tipoDte: TipoDte.FACTURA,
        datosOrigen: {} as any, documentoOrigenId: UniqueEntityId.desde('venta-123'),
        estado: EstadoDte.ACEPTADO,
        folio: Folio.crear(42),
        timbradoEn: null,
        trackId: TrackId.crear('T-1'),
        sobreId: null,
        xmlFirmado: null,
      },
      UniqueEntityId.desde('dte-123')
    );

    documentosRepository.buscarPorOrigen.mockResolvedValue(dteExistente);

    const result = await useCase.execute('venta-123');

    expect(result).toEqual({
      dteId: 'dte-123',
      tipoDte: 33,
      tipoDteDescripcion: 'Factura electrónica',
      estado: 'aceptado',
      folio: 42,
      trackId: 'T-1',
      motivoRechazo: null,
      foliosAnulados: [],
      origen: { direccion: '', comuna: '' },
    });
  });

  it('el rechazado dice el motivo del SII y los folios que quemó al volver a mandarse', async () => {
    const anulados = new InMemoryFolioAnuladoRepository();
    await anulados.registrarUnaVez({ tipoDte: 39, folio: 4567, dia: '2026-10-19', motivo: 'x', anuladoEn: new Date(), dteId: 'dte-9' });
    const rechazado = DocumentoTributario.desdePersistencia(
      {
        tipoDte: TipoDte.desdeCodigo(39),
        datosOrigen: {} as never,
        documentoOrigenId: UniqueEntityId.desde('venta-9'),
        estado: EstadoDte.RECHAZADO,
        folio: Folio.crear(4590),
        timbradoEn: null,
        trackId: null,
        sobreId: null,
        xmlFirmado: null,
        motivoRechazo: 'RUT receptor inválido',
      },
      UniqueEntityId.desde('dte-9'),
    );
    documentosRepository.buscarPorOrigen.mockResolvedValue(rechazado);

    const result = await new ConsultarDtePorOrigenUseCase(documentosRepository, anulados).execute('venta-9');

    expect(result).toMatchObject({ motivoRechazo: 'RUT receptor inválido', foliosAnulados: [4567] });
  });
});
