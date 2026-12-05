import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionInput, CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { TipoNotificacion } from '../../domain/value-objects/tipo-notificacion.vo';
import { OnBoletaDeLaCajaDescartadaHandler } from './on-boleta-de-la-caja-descartada.handler';

/** Se descartó una venta de la caja con la boleta ya impresa: el dueño sabe que ese folio no llegó al SII. */
describe('OnBoletaDeLaCajaDescartadaHandler', () => {
  function armar() {
    const suscritos: string[] = [];
    const creados: CrearNotificacionInput[] = [];
    const correos: Array<{ texto: string }> = [];
    const bus = { subscribe: (nombre: string) => suscritos.push(nombre) } as unknown as DomainEventBus;
    const crear = {
      execute: (input: CrearNotificacionInput) => {
        creados.push(input);
        return Promise.resolve({ id: 'aviso-1', creada: true });
      },
    } as unknown as CrearNotificacionUseCase;
    const dueno = {
      buscar: () => Promise.resolve({ correo: 'dueno@almacen.cl', nombreNegocio: 'Almacén Rosa', subdominio: 'rosa' }),
    };
    const correo = { enviar: (c: { texto: string }) => Promise.resolve(void correos.push(c)) };
    return {
      handler: new OnBoletaDeLaCajaDescartadaHandler(bus, crear, dueno as never, correo as never),
      suscritos,
      creados,
      correos,
    };
  }

  it('se suscribe a caja.boleta-descartada', () => {
    const { handler, suscritos } = armar();
    handler.onModuleInit();
    expect(suscritos).toEqual(['caja.boleta-descartada']);
  });

  it('dice qué folio no llegó, cuánto era y cuándo; solo para administradores y también al correo del dueño', async () => {
    const { handler, creados, correos } = armar();
    await handler.manejar({
      eventName: 'caja.boleta-descartada',
      aggregateId: 'caja-1:venta-1',
      occurredOn: new Date('2026-11-28T15:00:00Z'),
      folio: 1203,
      total: 12500,
      // Por el buzón la hora llega en texto.
      hechaEn: '2026-11-28T13:05:00.000Z',
    });

    expect(creados).toHaveLength(1);
    expect(creados[0]).toMatchObject({
      tipo: 'folio_sin_enviar',
      titulo: 'La boleta N° 1.203 de la caja no llegó al SII',
      datosContexto: { claveIdempotencia: 'caja-1:venta-1', folio: 1203 },
      referenciaId: 'boleta-descartada:caja-1:venta-1',
    });
    expect(creados[0].mensaje).toContain('por $12.500, hecha el sábado 28 de noviembre a las 10:05');
    expect(creados[0].mensaje).toContain('Anúlalo en el sitio del SII');
    expect(TipoNotificacion.desdeCodigo('folio_sin_enviar').esDeAdministracion).toBe(true);
    expect(correos).toHaveLength(1);
    expect(correos[0].texto).toContain('https://rosa.higestio.com/bitacora');
  });
});
