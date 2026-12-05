import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { EmitirDteParaVentaUseCase } from '../../application/dte/emitir-dte-para-venta.use-case';
import { ComprobanteEmitidoHandler } from './comprobante-emitido.handler';

describe('ComprobanteEmitidoHandler', () => {
  let handler: ComprobanteEmitidoHandler;
  let bus: jest.Mocked<DomainEventBus>;
  let emitirDte: jest.Mocked<EmitirDteParaVentaUseCase>;

  const snapshotBase = {
    fechaEmision: new Date('2026-07-13T00:00:00Z'),
    afecto: true,
    receptor: {
      rut: { valor: '12345678-9' },
      razonSocial: 'Juan Perez',
      giro: 'Ventas',
      direccion: 'Calle 1',
      comuna: 'Santiago',
      ciudad: 'Santiago',
    },
    totales: {
      netoGravado: { pesos: 1000 },
      exento: { pesos: 0 },
      iva: { pesos: 190 },
      total: { pesos: 1190 },
    },
    formaPago: { valor: 'credito' },
    lineas: [
      {
        numeroLinea: 1,
        descripcion: 'Item 1',
        cantidad: 1,
        precioUnitario: { pesos: 1000 },
        montoLinea: { pesos: 1000 },
        exenta: false,
        unidadMedida: 'un',
      },
    ],
  };

  const expectedDatosOrigenBase = {
    fechaEmision: new Date('2026-07-13T00:00:00Z'),
    formaPago: 2,
    receptor: {
      rut: '12345678-9',
      razonSocial: 'Juan Perez',
      giro: 'Ventas',
      direccion: 'Calle 1',
      comuna: 'Santiago',
      ciudad: 'Santiago',
    },

    totales: {
      neto: 1000,
      exento: 0,
      iva: 190,
      total: 1190,
    },
    detalles: [
      {
        numeroLinea: 1,
        nombre: 'Item 1',
        cantidad: 1,
        precioUnitario: 1000,
        monto: 1000,
        exenta: false,
        unidadMedida: 'un',
      }
    ],
    referencia: null,
  };

  beforeEach(() => {
    bus = {
      subscribe: jest.fn(),
      publish: jest.fn(),
      publishAll: jest.fn(),
    } as any;

    emitirDte = {
      execute: jest.fn(),
    } as any;

    handler = new ComprobanteEmitidoHandler(bus, emitirDte);
  });

  it('debe suscribirse a los eventos correctos en onModuleInit', () => {
    handler.onModuleInit();
    expect(bus.subscribe).toHaveBeenCalledWith('comprobante.emitido', expect.any(Function));
    expect(bus.subscribe).toHaveBeenCalledWith('nota-credito.emitida', expect.any(Function));
    expect(bus.subscribe).toHaveBeenCalledWith('nota-debito.emitida', expect.any(Function));
  });

  it('debe manejar comprobante.emitido para boleta afecta (tipo 39)', async () => {
    handler.onModuleInit();
    const call = bus.subscribe.mock.calls.find((c) => c[0] === 'comprobante.emitido');
    const callback = call![1];

    await callback({
      eventName: 'comprobante.emitido',
      aggregateId: 'boleta-1',
      occurredOn: new Date(),
      tipoDocumento: 'boleta',
      numero: 1,
      snapshot: snapshotBase,
    } as any);

    expect(emitirDte.execute).toHaveBeenCalledWith({
      documentoOrigenId: 'boleta-1',
      tipoDteCodigo: 39,
      datosOrigen: expectedDatosOrigenBase,
      hoy: expect.any(Date),
    });
  });

  it('debe manejar comprobante.emitido para factura afecta (tipo 33)', async () => {
    handler.onModuleInit();
    const call = bus.subscribe.mock.calls.find((c) => c[0] === 'comprobante.emitido');
    const callback = call![1];

    await callback({
      eventName: 'comprobante.emitido',
      aggregateId: 'factura-1',
      occurredOn: new Date(),
      tipoDocumento: 'factura',
      numero: 1,
      snapshot: snapshotBase,
    } as any);

    expect(emitirDte.execute).toHaveBeenCalledWith({
      documentoOrigenId: 'factura-1',
      tipoDteCodigo: 33,
      datosOrigen: expectedDatosOrigenBase,
      hoy: expect.any(Date),
    });
  });

  it('debe manejar nota-credito.emitida como tipo 61', async () => {
    handler.onModuleInit();
    const call = bus.subscribe.mock.calls.find((c) => c[0] === 'nota-credito.emitida');
    const callback = call![1];

    await callback({
      eventName: 'nota-credito.emitida',
      aggregateId: 'nc-1',
      comprobanteId: 'factura-1',
      occurredOn: new Date(),
      numero: 1,
      motivo: 'Anula documento',
      referencia: {
        tipoDocumento: 'factura',
        folioOriginal: 1,
        fecha: new Date('2026-07-10T00:00:00Z'),
        codRef: 3,
      },
      snapshot: snapshotBase,
    } as any);

    expect(emitirDte.execute).toHaveBeenCalledWith({
      documentoOrigenId: 'nc-1',
      documentoReferenciaId: 'factura-1',
      tipoDteCodigo: 61,
      datosOrigen: {
        ...expectedDatosOrigenBase,
        referencia: {
          tipoDocumento: 'factura',
          numero: 1,
          fecha: new Date('2026-07-10T00:00:00Z'),
          motivo: 'Anula documento',
          codigoReferencia: 3,
          folioReferencia: null,
          tipoDteReferencia: null,
        },
      },
      hoy: expect.any(Date),
    });
  });

  it('debe manejar nota-debito.emitida como tipo 56', async () => {
    handler.onModuleInit();
    const call = bus.subscribe.mock.calls.find((c) => c[0] === 'nota-debito.emitida');
    const callback = call![1];

    await callback({
      eventName: 'nota-debito.emitida',
      aggregateId: 'nd-1',
      comprobanteId: 'factura-1',
      occurredOn: new Date(),
      numero: 1,
      motivo: 'Recargo',
      referencia: {
        tipoDocumento: 'factura',
        folioOriginal: 1,
        fecha: new Date('2026-07-10T00:00:00Z'),
        codRef: 1,
      },
      snapshot: snapshotBase,
    } as any);

    expect(emitirDte.execute).toHaveBeenCalledWith({
      documentoOrigenId: 'nd-1',
      documentoReferenciaId: 'factura-1',
      tipoDteCodigo: 56,
      datosOrigen: {
        ...expectedDatosOrigenBase,
        referencia: {
          tipoDocumento: 'factura',
          numero: 1,
          fecha: new Date('2026-07-10T00:00:00Z'),
          motivo: 'Recargo',
          codigoReferencia: 1,
          folioReferencia: null,
          tipoDteReferencia: null,
        },
      },
      hoy: expect.any(Date),
    });
  });
});
