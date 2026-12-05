import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SIN_TENANT } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionInput, CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { CobroSinVentaEvent, OnCobroSinVentaHandler } from './on-cobro-sin-venta.handler';

/** M0-RF6: un cobro aprobado sin venta se vuelve un aviso para los administradores. */
describe('OnCobroSinVentaHandler', () => {
  const evento: CobroSinVentaEvent = {
    eventName: 'pago-pos.cobro-sin-venta',
    aggregateId: 'intento-1',
    occurredOn: new Date('2026-09-16T15:10:00Z'),
    intentoId: 'intento-1',
    ventaId: 'venta-1',
    monto: 12_990,
  };

  function armar() {
    const suscritos: string[] = [];
    const creados: CrearNotificacionInput[] = [];
    const bus = { subscribe: (nombre: string) => suscritos.push(nombre) } as unknown as DomainEventBus;
    const crear = {
      execute: (input: CrearNotificacionInput) => {
        creados.push(input);
        return Promise.resolve({ id: 'aviso-1', creada: true });
      },
    } as unknown as CrearNotificacionUseCase;
    return { handler: new OnCobroSinVentaHandler(bus, crear), suscritos, creados };
  }

  it('se suscribe a pago-pos.cobro-sin-venta', () => {
    const { handler, suscritos } = armar();

    handler.onModuleInit();

    expect(suscritos).toEqual(['pago-pos.cobro-sin-venta']);
  });

  it('avisa cuánto se cobró y qué hay que hacer, una vez por cobro', async () => {
    const { handler, creados } = armar();

    await handler.manejar(evento);

    expect(creados).toEqual([
      {
        tenantId: SIN_TENANT,
        tipo: 'cobro_sin_venta',
        titulo: 'Se cobraron $12.990 con tarjeta y la venta no quedó hecha',
        mensaje:
          'La máquina aprobó el pago, pero la venta sigue sin boleta. Revisa los cobros sin venta: hay que emitir la venta o devolver el pago.',
        datosContexto: { intentoId: 'intento-1', ventaId: 'venta-1' },
        referenciaId: 'cobro-sin-venta:intento-1',
      },
    ]);
  });
});
