import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionInput, CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { TipoNotificacion } from '../../domain/value-objects/tipo-notificacion.vo';
import { OnTraspasoConFaltanteHandler } from './on-traspaso-con-faltante.handler';

/** Punto 4b: al recibir un traspaso faltó mercadería, y el administrador se entera. */
describe('OnTraspasoConFaltanteHandler', () => {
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
    return { handler: new OnTraspasoConFaltanteHandler(bus, crear), suscritos, creados };
  }

  it('se suscribe a traspaso.con-faltante', () => {
    const { handler, suscritos } = armar();
    handler.onModuleInit();
    expect(suscritos).toEqual(['traspaso.con-faltante']);
  });

  it('dice qué traspaso, qué faltó y cuánta plata; uno por traspaso y solo para administradores', async () => {
    const { handler, creados } = armar();
    await handler.manejar({
      eventName: 'traspaso.con-faltante',
      aggregateId: 'tr-1',
      occurredOn: new Date('2026-10-19T15:00:00Z'),
      numero: 4,
      origenNombre: 'Centro',
      destinoNombre: 'Norte',
      faltantes: [
        { descripcion: 'Coca 1,5 L', cantidad: 3 },
        { descripcion: 'Pan', cantidad: 1.5 },
      ],
      costo: 2700,
    });

    expect(creados).toHaveLength(1);
    expect(creados[0]).toMatchObject({
      tipo: 'traspaso_con_faltante',
      titulo: 'Faltó mercadería en el traspaso N° 4',
      referenciaId: 'traspaso-faltante:tr-1',
    });
    expect(creados[0].mensaje).toContain('de Centro a Norte');
    expect(creados[0].mensaje).toContain('3 Coca 1,5 L, 1,5 Pan');
    expect(creados[0].mensaje).toContain('$2.700');
    expect(TipoNotificacion.desdeCodigo('traspaso_con_faltante').esDeAdministracion).toBe(true);
  });
});
