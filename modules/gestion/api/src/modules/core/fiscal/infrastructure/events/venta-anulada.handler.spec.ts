import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { EstadoDte } from '../../domain/value-objects/estado-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { InMemoryDocumentoTributarioRepository } from '../persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemoryFolioAnuladoRepository } from '../persistence/in-memory/in-memory-folio-anulado.repository';
import { VentaAnuladaHandler } from './venta-anulada.handler';

describe('VentaAnuladaHandler · el folio de la venta rechazada que se anula queda anulado', () => {
  let documentos: InMemoryDocumentoTributarioRepository;
  let anulados: InMemoryFolioAnuladoRepository;
  let handler: VentaAnuladaHandler;
  const CUANDO = new Date('2026-10-19T15:00:00Z');

  beforeEach(() => {
    documentos = new InMemoryDocumentoTributarioRepository();
    anulados = new InMemoryFolioAnuladoRepository();
    handler = new VentaAnuladaHandler(new DomainEventBus(), documentos, anulados);
  });

  async function documentoDe(ventaId: string, veredicto: EstadoDte | null): Promise<DocumentoTributario> {
    const dte = DocumentoTributario.crear({
      tipoDte: TipoDte.BOLETA,
      documentoOrigenId: UniqueEntityId.desde(ventaId),
      datosOrigen: {} as never,
    });
    dte.timbrar(Folio.crear(4567), CUANDO);
    dte.registrarXmlFirmado('<DTE/>');
    dte.marcarEnviado(TrackId.crear('123'), UniqueEntityId.crear());
    if (veredicto) dte.resolver(veredicto, 'RUT inválido');
    await documentos.guardar(dte);
    return dte;
  }

  const anulada = (ventaId: string, folio = 12) =>
    handler.manejar({ eventName: 'comprobante.anulado', aggregateId: ventaId, occurredOn: CUANDO, folio });

  it('la rechazada que se anula deja su folio en el registro, con su documento y el día de la anulación', async () => {
    const dte = await documentoDe('venta-1', EstadoDte.RECHAZADO);

    await anulada('venta-1');

    expect(await anulados.delDiaChileno('2026-10-19')).toEqual([
      expect.objectContaining({ tipoDte: 39, folio: 4567, motivo: 'venta anulada tras el rechazo del SII' }),
    ]);
    expect(await anulados.delDocumento(dte.id.toString())).toEqual([4567]);
  });

  it('el evento repetido (camino rápido y buzón) no lo anota dos veces ni falla', async () => {
    await documentoDe('venta-1', EstadoDte.RECHAZADO);
    await anulada('venta-1');
    await expect(anulada('venta-1')).resolves.toBeUndefined();
    expect(await anulados.delDiaChileno('2026-10-19')).toHaveLength(1);
  });

  it('el borrador descartado, o una venta cuyo documento no está rechazado, no anota nada', async () => {
    await documentoDe('venta-2', EstadoDte.ACEPTADO);
    await anulada('venta-2');
    await anulada('borrador', 0);
    await anulada('sin-documento');
    expect(await anulados.delDiaChileno('2026-10-19')).toEqual([]);
  });
});
