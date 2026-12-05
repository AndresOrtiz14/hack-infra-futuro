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
 * LA FACTURA QUE CUBRE UNA GUÍA, LA NOMBRA (24-10-2026).
 *
 * El reparto sale con su guía de despacho electrónica (DTE 52) y se factura
 * después. Ventas avisa la factura con el despacho que cubre
 * (`remitoOrigenId`), y la factura tiene que decir qué guía es: `TpoDocRef`
 * 52, su folio y su fecha. Antes el handler pasaba la referencia en null.
 *
 * El recorrido es el real: el handler, el caso de uso y el armador del XML.
 */
describe('La factura de un despacho con guía electrónica', () => {
  const FOLIO_DE_LA_GUIA = 88;

  function armar(guia: { tipoDte: TipoDte; estado: EstadoDte } | null) {
    const callbacks = new Map<string, (evento: unknown) => Promise<void>>();
    const bus = {
      subscribe: jest.fn((nombre: string, cb: (evento: unknown) => Promise<void>) => callbacks.set(nombre, cb)),
    } as unknown as DomainEventBus;
    const laGuia =
      guia === null
        ? null
        : DocumentoTributario.desdePersistencia(
            {
              tipoDte: guia.tipoDte,
              datosOrigen: { fechaEmision: new Date(2026, 9, 20, 9, 0, 0) } as never,
              documentoOrigenId: UniqueEntityId.desde('remito-1'),
              estado: guia.estado,
              folio: Folio.crear(FOLIO_DE_LA_GUIA),
              timbradoEn: null,
              trackId: null,
              sobreId: null,
              xmlFirmado: null,
            },
            UniqueEntityId.desde('dte-guia'),
          );
    let guardado: DocumentoTributario | null = null;
    const documentos = {
      buscarPorOrigen: jest.fn((id: UniqueEntityId) => Promise.resolve(id.toString() === 'remito-1' ? laGuia : null)),
      timbrarYGuardarAtomico: jest.fn((documento: DocumentoTributario) => {
        guardado = documento;
        return Promise.resolve({ caf: { pullDomainEvents: () => [] } });
      }),
    } as unknown as DocumentoTributarioRepository;
    const cafs = { cafVigentePara: jest.fn().mockResolvedValue({}) } as unknown as CafRepository;
    const emisor = {
      obtenerEmisor: jest.fn().mockResolvedValue({
        rut: '76086428-5',
        razonSocial: 'PANADERIA LA ESPIGA SPA',
        giro: 'ELABORACION DE PAN',
        actividadEconomica: [107100],
        direccionOrigen: 'BARROS ARANA 1068',
        comunaOrigen: 'CONCEPCION',
        fechaResolucion: '2014-08-22',
        numeroResolucion: 80,
        codigoSucursalSii: null,
      }),
    };
    new ComprobanteEmitidoHandler(bus, new EmitirDteParaVentaUseCase(cafs, documentos, { publish: jest.fn() }, emisor)).onModuleInit();

    return async (remitoOrigenId: string | null) => {
      await callbacks.get('comprobante.emitido')!({
        eventName: 'comprobante.emitido',
        aggregateId: 'venta-1',
        occurredOn: new Date(),
        tipoDocumento: 'factura',
        numero: 1,
        remitoOrigenId,
        snapshot: {
          fechaEmision: new Date(2026, 9, 24),
          afecto: true,
          receptor: {
            rut: { valor: '76123456-0' },
            razonSocial: 'ALMACEN DONA ROSA LIMITADA',
            giro: 'ALMACEN',
            direccion: 'O HIGGINS 456',
            comuna: 'TALCAHUANO',
            ciudad: null,
          },
          totales: { netoGravado: { pesos: 8824 }, exento: { pesos: 0 }, iva: { pesos: 1676 }, total: { pesos: 10500 } },
          formaPago: { valor: 'credito' },
          lineas: [
            {
              numeroLinea: 1,
              descripcion: 'Pan amasado',
              cantidad: 30,
              precioUnitario: { pesos: 294 },
              precioUnitarioBruto: { pesos: 350 },
              descuento: { pesos: 0 },
              montoLinea: { pesos: 8824 },
              exenta: false,
              unidadMedida: 'un',
            },
          ],
        },
      });
      if (guardado === null) throw new Error('la factura no llegó a guardarse');
      const factura: DocumentoTributario = guardado;
      return construirDocumento({
        datos: factura.datosOrigen,
        tipoDte: factura.tipoDte,
        folio: 1,
        timbre: '<TED version="1.0">…</TED>',
        id: 'T_1',
        momentoDeFirma: new Date(2026, 9, 24, 10, 0, 0),
      });
    };
  }

  it('referencia la guía 52 con su folio y su fecha, sin código de corrección', async () => {
    const xml = await armar({ tipoDte: TipoDte.GUIA_DESPACHO, estado: EstadoDte.ACEPTADO })('remito-1');
    expect(xml).toContain(
      `<Referencia>\r\n<NroLinRef>1</NroLinRef>\r\n<TpoDocRef>52</TpoDocRef>\r\n<FolioRef>${FOLIO_DE_LA_GUIA}</FolioRef>\r\n<FchRef>2026-10-20</FchRef>\r\n</Referencia>`,
    );
  });

  it('si el despacho salió con guía interna, no hay guía que referenciar', async () => {
    const xml = await armar(null)('remito-1');
    expect(xml).not.toContain('<Referencia>');
  });

  it('una guía que el SII rechazó no se referencia', async () => {
    const xml = await armar({ tipoDte: TipoDte.GUIA_DESPACHO, estado: EstadoDte.RECHAZADO })('remito-1');
    expect(xml).not.toContain('<Referencia>');
  });

  it('la venta que no viene de un despacho sale como siempre', async () => {
    const xml = await armar({ tipoDte: TipoDte.GUIA_DESPACHO, estado: EstadoDte.ACEPTADO })(null);
    expect(xml).not.toContain('<Referencia>');
  });
});
