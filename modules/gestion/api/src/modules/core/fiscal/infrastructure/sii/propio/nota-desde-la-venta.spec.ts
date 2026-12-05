import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EmitirDteParaVentaUseCase } from '../../../application/dte/emitir-dte-para-venta.use-case';
import { DocumentoTributario } from '../../../domain/entities/documento-tributario.entity';
import { CafRepository } from '../../../domain/repositories/caf.repository';
import { DocumentoTributarioRepository } from '../../../domain/repositories/documento-tributario.repository';
import { EstadoDte } from '../../../domain/value-objects/estado-dte.vo';
import { Folio } from '../../../domain/value-objects/folio.vo';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { ComprobanteEmitidoHandler } from '../../events/comprobante-emitido.handler';
import { construirDocumento } from './dte-xml.builder';

/**
 * LA NOTA DE CRÉDITO Y DE DÉBITO, DE LA VENTA AL XML POR EL CANAL PROPIO.
 *
 * Ventas avisa la nota con la referencia en SU idioma: `tipoDocumento:
 * 'boleta'` y el número interno. El SII exige en `<TpoDocRef>` el código del
 * documento corregido (39, 33...) y en `<FolioRef>` su folio. Antes el canal
 * propio copiaba la palabra recortada ("bol") y el SII rechazaba toda nota.
 *
 * El recorrido es el real: el handler que escucha a ventas, el caso de uso que
 * resuelve el documento original y el armador del XML. Solo los repositorios
 * son de mentira.
 */
describe('La nota que nace en ventas, escrita para el SII', () => {
  const FOLIO_DE_LA_BOLETA = 4521;

  function armarRecorrido(tipoOriginal: TipoDte) {
    const callbacks = new Map<string, (evento: unknown) => Promise<void>>();
    const bus = {
      subscribe: jest.fn((nombre: string, cb: (evento: unknown) => Promise<void>) => callbacks.set(nombre, cb)),
    } as unknown as DomainEventBus;

    const original = DocumentoTributario.desdePersistencia(
      {
        tipoDte: tipoOriginal,
        datosOrigen: {} as never,
        documentoOrigenId: UniqueEntityId.desde('venta-1'),
        estado: EstadoDte.ACEPTADO,
        folio: Folio.crear(FOLIO_DE_LA_BOLETA),
        timbradoEn: null,
        trackId: null,
        sobreId: null,
        xmlFirmado: null,
      },
      UniqueEntityId.desde('dte-original'),
    );

    let guardado: DocumentoTributario | null = null;
    const documentos = {
      buscarPorOrigen: jest.fn((id: UniqueEntityId) => Promise.resolve(id.toString() === 'venta-1' ? original : null)),
      timbrarYGuardarAtomico: jest.fn((documento: DocumentoTributario) => {
        guardado = documento;
        return Promise.resolve({ caf: { pullDomainEvents: () => [] } });
      }),
    } as unknown as DocumentoTributarioRepository;
    const cafs = { cafVigentePara: jest.fn().mockResolvedValue({}) } as unknown as CafRepository;
    const emisor = {
      obtenerEmisor: jest.fn().mockResolvedValue({
        rut: '10932507-4',
        razonSocial: 'MINIMARKET DE PRUEBA',
        giro: 'VENTA AL POR MENOR',
        actividadEconomica: [471100],
        direccionOrigen: 'LOS CEREZOS 261',
        comunaOrigen: 'TOME',
        fechaResolucion: '2026-08-01',
        numeroResolucion: 80,
        codigoSucursalSii: null,
      }),
    };
    const usecase = new EmitirDteParaVentaUseCase(cafs, documentos, { publish: jest.fn() }, emisor);
    new ComprobanteEmitidoHandler(bus, usecase).onModuleInit();

    return {
      async emitirNota(evento: 'nota-credito.emitida' | 'nota-debito.emitida', tipoDocumento: string) {
        await callbacks.get(evento)!({
          eventName: evento,
          aggregateId: 'nota-1',
          comprobanteId: 'venta-1',
          occurredOn: new Date(),
          numero: 1,
          motivo: 'Devolucion',
          referencia: {
            tipoDocumento,
            // El número que trae ventas. A propósito distinto del folio, para
            // ver cuál de los dos termina en el XML.
            folioOriginal: 17,
            fecha: new Date(2026, 9, 10),
            codRef: 1,
          },
          snapshot: {
            fechaEmision: new Date(2026, 9, 12),
            afecto: true,
            receptor: {
              rut: { valor: '66666666-6' },
              razonSocial: null,
              giro: null,
              direccion: null,
              comuna: null,
              ciudad: null,
            },
            totales: {
              netoGravado: { pesos: 1000 },
              exento: { pesos: 0 },
              iva: { pesos: 190 },
              total: { pesos: 1190 },
            },
            formaPago: { valor: 'contado' },
            lineas: [
              {
                numeroLinea: 1,
                descripcion: 'Pan',
                cantidad: 1,
                precioUnitario: { pesos: 1000 },
                montoLinea: { pesos: 1000 },
                exenta: false,
                unidadMedida: 'UN',
              },
            ],
          },
        });
        if (guardado === null) throw new Error('la nota no llegó a guardarse');
        const nota: DocumentoTributario = guardado;
        return construirDocumento({
          datos: nota.datosOrigen,
          tipoDte: nota.tipoDte,
          folio: 1,
          timbre: '<TED version="1.0">…</TED>',
          id: 'T_1',
          momentoDeFirma: new Date(2026, 9, 12, 10, 0, 0),
        });
      },
    };
  }

  it('la nota de crédito de una boleta referencia el 39 y el folio real', async () => {
    const xml = await armarRecorrido(TipoDte.BOLETA).emitirNota('nota-credito.emitida', 'boleta');

    expect(xml).toContain(`<TpoDocRef>39</TpoDocRef>\r\n<FolioRef>${FOLIO_DE_LA_BOLETA}</FolioRef>`);
    expect(xml).not.toContain('<TpoDocRef>bol');
  });

  it('la nota de débito de una factura referencia el 33 y el folio real', async () => {
    const xml = await armarRecorrido(TipoDte.FACTURA).emitirNota('nota-debito.emitida', 'factura');

    expect(xml).toContain(`<TpoDocRef>33</TpoDocRef>\r\n<FolioRef>${FOLIO_DE_LA_BOLETA}</FolioRef>`);
  });

  it('la de una boleta exenta referencia el 41', async () => {
    const xml = await armarRecorrido(TipoDte.BOLETA_EXENTA).emitirNota('nota-credito.emitida', 'boleta');

    expect(xml).toContain('<TpoDocRef>41</TpoDocRef>');
  });
});
