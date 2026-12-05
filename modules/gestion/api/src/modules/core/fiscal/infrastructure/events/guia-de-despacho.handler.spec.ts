import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { EmitirGuiaDeDespachoUseCase } from '../../application/dte/emitir-guia-de-despacho.use-case';
import { GuiaDeDespachoHandler } from './guia-de-despacho.handler';

/** Lo que el manejador le pasa a la guía desde cada evento, campo por campo. */
describe('El manejador de la guía de despacho', () => {
  function armar(resultado: unknown = { electronica: true, dteId: 'd', folio: 1 }) {
    const emitir = { execute: jest.fn().mockResolvedValue(resultado) };
    const handler = new GuiaDeDespachoHandler({} as DomainEventBus, emitir as unknown as EmitirGuiaDeDespachoUseCase);
    return { handler, emitir };
  }

  it('del remito emitido: la venta al cliente, con sus líneas y el momento en que salió', async () => {
    const { handler, emitir } = armar();
    await handler.manejarRemito({
      eventName: 'remito.emitido',
      aggregateId: 'remito-1',
      occurredOn: new Date('2026-10-24T12:00:00Z'),
      clienteId: 'cliente-1',
      numero: 7,
      lineas: [{ descripcion: 'Pan', cantidad: 3, precioUnitarioBruto: 350 }],
    });
    expect(emitir.execute).toHaveBeenCalledWith(
      { clase: 'venta', origenId: 'remito-1', clienteId: 'cliente-1', lineas: [{ descripcion: 'Pan', cantidad: 3, precioUnitarioBruto: 350 }] },
      new Date('2026-10-24T12:00:00Z'),
    );
  });

  it('del traspaso enviado: el traslado al local que recibe', async () => {
    const { handler, emitir } = armar({ electronica: false, motivo: 'sin_folios' });
    await handler.manejarTraspaso({
      eventName: 'traspaso.enviado',
      aggregateId: 'traspaso-1',
      // Del buzón llega como texto.
      occurredOn: '2026-10-24T12:00:00.000Z' as unknown as Date,
      numero: 3,
      guia: {
        destino: { nombre: 'Playa', direccion: 'Costanera 450', comuna: 'Talcahuano' },
        lineas: [{ descripcion: 'Harina', cantidad: 4, precioUnitario: 9000 } as never],
      },
    });
    expect(emitir.execute).toHaveBeenCalledWith(
      {
        clase: 'traslado',
        origenId: 'traspaso-1',
        destino: { nombre: 'Playa', direccion: 'Costanera 450', comuna: 'Talcahuano' },
        lineas: [{ descripcion: 'Harina', cantidad: 4 }],
      },
      new Date('2026-10-24T12:00:00Z'),
    );
  });

  it('la guía del traspaso sale del local de origen, aunque quien envía esté parado en otro (24-10-2026)', async () => {
    const vistos: Array<string | null> = [];
    const emitir = {
      execute: jest.fn(() => {
        vistos.push(SucursalContext.filtro());
        return Promise.resolve({ electronica: true, dteId: 'd', folio: 1 });
      }),
    };
    const handler = new GuiaDeDespachoHandler({} as DomainEventBus, emitir as unknown as EmitirGuiaDeDespachoUseCase);
    const evento = {
      eventName: 'traspaso.enviado',
      aggregateId: 'traspaso-1',
      occurredOn: new Date('2026-10-24T12:00:00Z'),
      numero: 3,
      origenId: 'local-a',
      guia: { destino: { nombre: 'B', direccion: null }, lineas: [{ descripcion: 'Harina', cantidad: 4 }] },
    };
    // El administrador parado en el local que recibe.
    await SucursalContext.runEn('local-b', () => handler.manejarTraspaso(evento));
    // Y el administrador en "Todos los locales".
    await SucursalContext.run({ tipo: 'consolidado' }, () => handler.manejarTraspaso(evento));
    expect(vistos).toEqual(['local-a', 'local-a']);
  });

  it('un remito de antes, sin líneas, no se toca', async () => {
    const { handler, emitir } = armar();
    await handler.manejarRemito({ eventName: 'remito.emitido', aggregateId: 'r', occurredOn: new Date(), clienteId: 'c', numero: 1 });
    expect(emitir.execute).not.toHaveBeenCalled();
  });
});
