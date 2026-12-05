import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocio, DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { InMemoryNotificacionRepository } from '../persistence/in-memory/in-memory-notificacion.repository';
import { OnFoliosPorAcabarseHandler } from './on-folios-por-acabarse.handler';

class CorreoAnotado extends CorreoPort {
  enviados: CorreoASalir[] = [];
  falla = false;
  estaConfigurado(): boolean {
    return true;
  }
  enviar(correo: CorreoASalir): Promise<void> {
    if (this.falla) return Promise.reject(new Error('Resend no contesta'));
    this.enviados.push(correo);
    return Promise.resolve();
  }
}

class DuenoFijo extends DuenoDelNegocioPort {
  constructor(private readonly dueno: DuenoDelNegocio | null) {
    super();
  }
  buscar(): Promise<DuenoDelNegocio | null> {
    return Promise.resolve(this.dueno);
  }
  /** Los folios son de todo el negocio: este aviso no pregunta por los administradores. */
  administradoresActivos(): Promise<string[]> {
    return Promise.resolve([]);
  }
}

/**
 * EL AVISO DE FOLIOS POR ACABARSE LLEGA A LA CAMPANA Y AL CORREO DEL DUEÑO (O5-RF3).
 */
describe('OnFoliosPorAcabarseHandler', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  const DUENO: DuenoDelNegocio = { correo: 'claudio@minimarket.cl', nombreNegocio: 'Minimarket Don Claudio', subdominio: 'donclaudio' };
  const EVENTO = {
    eventName: 'folios.por_acabarse',
    aggregateId: 'aviso-1',
    occurredOn: new Date(),
    tipoDte: 39,
    nivel: 7,
    foliosDisponibles: 60,
    consumoUltimos7Dias: 70,
    diasRestantes: 6,
    juego: 'juego-1',
  };

  let notificaciones: InMemoryNotificacionRepository;
  let correo: CorreoAnotado;

  function handlerCon(dueno: DuenoDelNegocio | null = DUENO) {
    notificaciones = new InMemoryNotificacionRepository();
    correo = new CorreoAnotado();
    const bus = new DomainEventBus();
    const handler = new OnFoliosPorAcabarseHandler(
      bus,
      new CrearNotificacionUseCase(notificaciones, { publish: jest.fn().mockResolvedValue(undefined) }),
      new DuenoFijo(dueno),
      correo,
    );
    handler.onModuleInit();
    return { handler, bus };
  }

  const avisosDelNegocio = () =>
    TenantContext.run(NEGOCIO, async () =>
      (await notificaciones.noLeidasPara(UniqueEntityId.desde('un-administrador'))).map((n) => ({
        tipo: n.tipo.codigo,
        titulo: n.titulo,
        mensaje: n.mensaje,
      })),
    );

  it('deja el aviso en la campana y le escribe al dueño con el enlace a la pestaña SII', async () => {
    const { bus } = handlerCon();

    await TenantContext.run(NEGOCIO, () => bus.publish([EVENTO]));

    expect(await avisosDelNegocio()).toEqual([
      {
        tipo: 'folios_por_acabarse',
        titulo: 'Te quedan folios de boleta electrónica para unos 6 días',
        mensaje:
          'Quedan 60 folios para unos 6 días y en los últimos 7 días usaste 70. Carga folios nuevos en ' +
          'Configuración, pestaña SII: sin folios, la venta no puede emitir su documento.',
      },
    ]);
    expect(correo.enviados).toHaveLength(1);
    expect(correo.enviados[0]).toMatchObject({
      para: 'claudio@minimarket.cl',
      asunto: 'Te quedan folios de boleta electrónica para unos 6 días',
    });
    expect(correo.enviados[0].texto).toContain('https://donclaudio.higestio.com/configuracion?pestana=sii');
  });

  it('el mismo evento entregado dos veces (camino rápido + buzón) no repite ni el aviso ni el correo', async () => {
    const { handler } = handlerCon();

    await TenantContext.run(NEGOCIO, async () => {
      await handler.manejar(EVENTO);
      await handler.manejar(EVENTO);
    });

    expect(await avisosDelNegocio()).toHaveLength(1);
    expect(correo.enviados).toHaveLength(1);
  });

  it('el aviso urgente lo dice sin rodeos', async () => {
    const { handler } = handlerCon();

    await TenantContext.run(NEGOCIO, () =>
      handler.manejar({ ...EVENTO, nivel: 2, foliosDisponibles: 8, consumoUltimos7Dias: 0, diasRestantes: null }),
    );

    expect(await avisosDelNegocio()).toEqual([
      {
        tipo: 'folios_por_acabarse',
        titulo: 'Se te acaban los folios de boleta electrónica',
        mensaje:
          'Quedan 8 folios. Carga folios nuevos en Configuración, pestaña SII: sin folios, la venta no puede ' +
          'emitir su documento.',
      },
    ]);
  });

  it('sin correo del dueño, el aviso queda en la campana igual', async () => {
    const { handler } = handlerCon(null);

    await TenantContext.run(NEGOCIO, () => handler.manejar(EVENTO));

    expect(await avisosDelNegocio()).toHaveLength(1);
    expect(correo.enviados).toHaveLength(0);
  });

  it('si el correo falla, no revienta: el aviso ya está en la campana', async () => {
    const { handler } = handlerCon();
    correo.falla = true;

    await expect(TenantContext.run(NEGOCIO, () => handler.manejar(EVENTO))).resolves.toBeUndefined();

    expect(await avisosDelNegocio()).toHaveLength(1);
  });
});
