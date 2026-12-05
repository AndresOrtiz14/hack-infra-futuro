import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { InMemoryNotificacionRepository } from '../persistence/in-memory/in-memory-notificacion.repository';
import { OnVentaSinBoletaDeLaCajaHandler, diaEnChile } from './on-venta-sin-boleta-de-la-caja.handler';

/**
 * LA CAJA INSTALADA VENDIÓ SIN BOLETA EN UN NEGOCIO QUE EMITE (hallazgo H4 de
 * la revisión del hallazgo D, 03-12-2026). Un aviso por caja y por día, con
 * cuántas van y por cuánto, no uno por venta; solo a los administradores.
 */
describe('El aviso de las ventas sin boleta de la caja', () => {
  const NEGOCIO = UniqueEntityId.crear().toString();
  const ADMIN = UniqueEntityId.crear().toString();
  const CAJERO = UniqueEntityId.crear().toString();
  const CAJA = 'a1b2c3d4-0000-4000-8000-0000000000f4';
  const OTRA_CAJA = 'e5f6a7b8-0000-4000-8000-0000000000f5';

  let notificaciones: InMemoryNotificacionRepository;
  let handler: OnVentaSinBoletaDeLaCajaHandler;

  beforeEach(() => {
    notificaciones = new InMemoryNotificacionRepository();
    handler = new OnVentaSinBoletaDeLaCajaHandler(
      new DomainEventBus(),
      new CrearNotificacionUseCase(notificaciones, { publish: jest.fn().mockResolvedValue(undefined) }),
      notificaciones,
    );
  });

  // Las 11:00 del 03-12 en Chile (verano, UTC-3).
  const ventaSinBoleta = (ventaId: string, total: number, cambios: Record<string, unknown> = {}) => ({
    eventName: 'venta.caja-sin-boleta',
    aggregateId: ventaId,
    occurredOn: new Date('2026-12-03T14:00:00.000Z'),
    correlativo: 1,
    dispositivoId: CAJA,
    total,
    ...cambios,
  });

  const manejar = (...eventos: Array<ReturnType<typeof ventaSinBoleta>>) =>
    TenantContext.run(NEGOCIO, async () => {
      for (const e of eventos) await handler.manejar(e);
    });

  const avisosDelAdmin = () =>
    TenantContext.run(NEGOCIO, async () => await notificaciones.noLeidasPara(UniqueEntityId.desde(ADMIN)));

  it('la primera venta del día crea un aviso para los administradores, con la caja, el día y el monto', async () => {
    await manejar(ventaSinBoleta('venta-1', 50000));

    const [aviso] = await avisosDelAdmin();
    expect(aviso.tipo.codigo).toBe('venta_sin_boleta_de_la_caja');
    expect(aviso.titulo).toBe('La caja instalada a1b2c3d4 vendió sin boleta el 03-12-2026');
    expect(aviso.mensaje).toContain('1 venta sin boleta por $50.000 en total, hechas el 03-12-2026');
    expect(aviso.mensaje).toContain('nadie las autorizó con la clave de un administrador');
    expect(aviso.soloAdministradores).toBe(true);
    const delCajero = await TenantContext.run(NEGOCIO, () =>
      notificaciones.noLeidasPara({ usuarioId: UniqueEntityId.desde(CAJERO), esAdmin: false, sucursalId: null }),
    );
    expect(delCajero).toEqual([]);
  });

  it('las demás ventas de la misma caja y el mismo día suman al mismo aviso: cuántas y por cuánto', async () => {
    await manejar(ventaSinBoleta('venta-1', 50000), ventaSinBoleta('venta-2', 12500), ventaSinBoleta('venta-3', 2500));

    const avisos = await avisosDelAdmin();
    expect(avisos).toHaveLength(1);
    expect(avisos[0].mensaje).toContain('3 ventas sin boleta por $65.000 en total');
    expect(avisos[0].datosContexto).toEqual(
      expect.objectContaining({ cantidad: 3, total: 65000, dia: '2026-12-03', dispositivoId: CAJA }),
    );
  });

  it('el reintento de la misma subida no suma dos veces', async () => {
    await manejar(ventaSinBoleta('venta-1', 50000), ventaSinBoleta('venta-1', 50000));

    const [aviso] = await avisosDelAdmin();
    expect(aviso.mensaje).toContain('1 venta sin boleta por $50.000');
  });

  it('otra caja, u otro día, es otro aviso', async () => {
    await manejar(
      ventaSinBoleta('venta-1', 50000),
      ventaSinBoleta('venta-2', 1000, { dispositivoId: OTRA_CAJA }),
      // Las 10:00 del 04-12 en Chile.
      ventaSinBoleta('venta-3', 2000, { occurredOn: new Date('2026-12-04T13:00:00.000Z') }),
    );

    expect((await avisosDelAdmin()).map((a) => a.titulo).sort()).toEqual([
      'La caja instalada a1b2c3d4 vendió sin boleta el 03-12-2026',
      'La caja instalada a1b2c3d4 vendió sin boleta el 04-12-2026',
      'La caja instalada e5f6a7b8 vendió sin boleta el 03-12-2026',
    ]);
  });

  it('sin decir la caja, el aviso dice "una caja instalada"', async () => {
    await manejar(ventaSinBoleta('venta-1', 50000, { dispositivoId: null }));

    const [aviso] = await avisosDelAdmin();
    expect(aviso.titulo).toBe('Una caja instalada vendió sin boleta el 03-12-2026');
  });

  it('el día es el de Chile: las 23:30 del 03-12 es el 03-12 aunque en UTC ya sea el 04', () => {
    expect(diaEnChile(new Date('2026-12-04T02:30:00.000Z'))).toBe('2026-12-03');
  });
});
