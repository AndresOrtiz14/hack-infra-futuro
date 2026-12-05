import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionInput, CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { TipoNotificacion } from '../../domain/value-objects/tipo-notificacion.vo';
import { OnVentaConElTotalDeLaCajaHandler } from './on-venta-con-el-total-de-la-caja.handler';

/** La venta de la caja que quedó con lo que se cobró, y no con las promos de hoy: el dueño la revisa. */
describe('OnVentaConElTotalDeLaCajaHandler', () => {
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
    return { handler: new OnVentaConElTotalDeLaCajaHandler(bus, crear), suscritos, creados };
  }

  it('se suscribe a comprobante.con-el-total-de-la-caja', () => {
    const { handler, suscritos } = armar();
    handler.onModuleInit();
    expect(suscritos).toEqual(['comprobante.con-el-total-de-la-caja']);
  });

  it('dice cuánto se cobró y cuánto daban las promos de hoy; uno por venta y solo para administradores', async () => {
    const { handler, creados } = armar();
    await handler.manejar({
      eventName: 'comprobante.con-el-total-de-la-caja',
      aggregateId: 'venta-1',
      occurredOn: new Date('2026-11-28T15:00:00Z'),
      cobrado: 1500,
      delServidor: 2000,
    });

    expect(creados).toHaveLength(1);
    expect(creados[0]).toMatchObject({
      tipo: 'venta_por_revisar',
      titulo: 'Revisa una venta de la caja: se cobró $1.500 y con las promociones de hoy eran $2.000',
      datosContexto: { ventaId: 'venta-1', cobrado: 1500, delServidor: 2000 },
      referenciaId: 'venta-por-revisar:venta-1',
    });
    expect(creados[0].mensaje).toContain('la venta quedó con lo que se cobró');
    expect(TipoNotificacion.desdeCodigo('venta_por_revisar').esDeAdministracion).toBe(true);
  });
});
