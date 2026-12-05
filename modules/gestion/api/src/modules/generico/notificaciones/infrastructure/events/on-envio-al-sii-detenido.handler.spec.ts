import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocio, DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { InMemoryNotificacionRepository } from '../persistence/in-memory/in-memory-notificacion.repository';
import { OnEnvioAlSiiDetenidoHandler } from './on-envio-al-sii-detenido.handler';

class DuenoFijo extends DuenoDelNegocioPort {
  constructor(private readonly admins: string[]) {
    super();
  }
  buscar(): Promise<DuenoDelNegocio | null> {
    return Promise.resolve(null);
  }
  administradoresActivos(): Promise<string[]> {
    return Promise.resolve(this.admins);
  }
}

/**
 * R1.1 y R1.7 del repaso fiscal: el SII caído y las boletas que pasan la hora
 * sin salir llegan a la campana del administrador, una vez por día.
 */
describe('OnEnvioAlSiiDetenidoHandler', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  const OTRO_NEGOCIO = '00000000-0000-4000-8000-000000000002';
  const ADMIN = '00000000-0000-4000-8000-0000000000aa';
  const CAJERO = '00000000-0000-4000-8000-0000000000bb';

  let notificaciones: InMemoryNotificacionRepository;

  const handlerCon = (admins: string[]) =>
    new OnEnvioAlSiiDetenidoHandler(
      new DomainEventBus(),
      new CrearNotificacionUseCase(notificaciones, { publish: jest.fn().mockResolvedValue(undefined) }),
      new DuenoFijo(admins),
    );

  beforeEach(() => {
    notificaciones = new InMemoryNotificacionRepository();
  });

  const caido = {
    eventName: 'fiscal.envio-al-sii-detenido',
    aggregateId: 'sii-no-disponible',
    occurredOn: new Date(),
    cantidadDocumentos: 3,
    tipoSobre: 'boleta',
  };
  const atrasadas = { ...caido, aggregateId: 'boletas-atrasadas', cantidadDocumentos: 7 };

  const avisosDe = (usuario: string, negocio = NEGOCIO) =>
    TenantContext.run(negocio, async () => await notificaciones.noLeidasPara(UniqueEntityId.desde(usuario)));

  it('el SII caído: dice que las boletas saldrán solas, al administrador y no al cajero', async () => {
    await TenantContext.run(NEGOCIO, () => handlerCon([ADMIN]).manejar(caido));

    const [aviso] = await avisosDe(ADMIN);
    expect(aviso.titulo).toBe('El SII no está disponible');
    expect(aviso.mensaje).toContain('El SII no está disponible; las boletas saldrán solas cuando vuelva');
    expect(aviso.tipo.codigo).toBe('envio_en_duda');
    expect(await avisosDe(CAJERO)).toEqual([]);
  });

  it('la cola lo publica cada minuto mientras dure: UN aviso por día y por negocio', async () => {
    const handler = handlerCon([ADMIN]);
    await TenantContext.run(NEGOCIO, async () => {
      for (let minuto = 0; minuto < 180; minuto++) {
        await handler.manejar(caido);
      }
    });
    await TenantContext.run(OTRO_NEGOCIO, () => handler.manejar(caido));

    expect(await avisosDe(ADMIN)).toHaveLength(1);
    expect(await avisosDe(ADMIN, OTRO_NEGOCIO)).toHaveLength(1);
  });

  /**
   * R2.5 del repaso fiscal: la clave era solo el problema, y la caída avisada
   * por las boletas tapaba la de las facturas el mismo día.
   */
  it('la caída de las boletas y la de las facturas son dos avisos, y el de facturas dice facturas', async () => {
    const handler = handlerCon([ADMIN]);
    await TenantContext.run(NEGOCIO, async () => {
      await handler.manejar(caido);
      await handler.manejar({ ...caido, tipoSobre: 'dte' });
      await handler.manejar({ ...caido, tipoSobre: 'dte' });
    });

    const avisos = await avisosDe(ADMIN);
    expect(avisos).toHaveLength(2);
    expect(avisos.map((a) => a.mensaje)).toContainEqual(expect.stringContaining('las facturas y notas saldrán solas'));
  });

  it('las boletas atrasadas: cuántas son y qué revisar', async () => {
    await TenantContext.run(NEGOCIO, () =>
      handlerCon([ADMIN]).manejar({ ...atrasadas, motivo: 'No pudimos abrir el certificado digital.' }),
    );

    const [aviso] = await avisosDe(ADMIN);
    expect(aviso.titulo).toBe('Hay boletas que no han salido al SII');
    expect(aviso.mensaje).toContain('Hay 7 boletas que llevan más de 1 hora sin salir al SII');
    expect(aviso.mensaje).toContain('No pudimos abrir el certificado digital.');
    expect(aviso.mensaje).toContain('el certificado digital esté vigente y que queden folios cargados');
  });

  it('las facturas atrasadas (R2.6): dicen facturas, con su plazo de 1 día, y no tapan a las boletas', async () => {
    const facturas = { ...caido, aggregateId: 'documentos-atrasados', cantidadDocumentos: 2, tipoSobre: 'dte' };
    const handler = handlerCon([ADMIN]);
    await TenantContext.run(NEGOCIO, async () => {
      await handler.manejar({ ...facturas, motivo: 'No hay un certificado digital vigente.' });
      await handler.manejar(atrasadas);
    });

    const avisos = await avisosDe(ADMIN);
    expect(avisos).toHaveLength(2);
    const aviso = avisos.find((a) => a.titulo === 'Hay facturas que no han salido al SII')!;
    expect(aviso.mensaje).toContain('Hay 2 facturas o notas que llevan más de 1 día sin salir al SII');
    expect(aviso.mensaje).toContain('No hay un certificado digital vigente.');
    expect(aviso.mensaje).toContain('el certificado digital esté vigente');
  });

  it('la caída y las boletas atrasadas son dos problemas: un aviso de cada uno', async () => {
    const handler = handlerCon([ADMIN]);
    await TenantContext.run(NEGOCIO, async () => {
      await handler.manejar(caido);
      await handler.manejar(atrasadas);
      await handler.manejar(atrasadas);
    });

    expect(await avisosDe(ADMIN)).toHaveLength(2);
  });
});
