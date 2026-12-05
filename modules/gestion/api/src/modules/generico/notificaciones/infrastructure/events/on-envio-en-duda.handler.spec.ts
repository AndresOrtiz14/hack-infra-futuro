import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocio, DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { InMemoryNotificacionRepository } from '../persistence/in-memory/in-memory-notificacion.repository';
import { OnEnvioEnDudaHandler, resumenDelMotivo } from './on-envio-en-duda.handler';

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
 * EL ENVÍO EN DUDA LLEGA A LA CAMPANA DEL ADMINISTRADOR. Antes quedaba solo en
 * el log del servidor: los folios se quedaban quietos y nadie se enteraba.
 */
describe('OnEnvioEnDudaHandler', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  const ADMIN = '00000000-0000-4000-8000-0000000000aa';
  const CAJERO = '00000000-0000-4000-8000-0000000000bb';

  let notificaciones: InMemoryNotificacionRepository;

  const handlerCon = (admins: string[]) =>
    new OnEnvioEnDudaHandler(
      new DomainEventBus(),
      new CrearNotificacionUseCase(notificaciones, { publish: jest.fn().mockResolvedValue(undefined) }),
      new DuenoFijo(admins),
    );

  beforeEach(() => {
    notificaciones = new InMemoryNotificacionRepository();
  });

  const evento = {
    eventName: 'fiscal.envio-en-duda',
    aggregateId: 'sobre-1',
    occurredOn: new Date(),
    cantidadDocumentos: 3,
    tipoSobre: 'boleta',
    // 19-10-2026 a las 14:05 en Chile (UTC-3).
    enviadoEn: '2026-10-19T17:05:00.000Z',
  };

  const avisosDe = (usuario: string) =>
    TenantContext.run(NEGOCIO, async () => await notificaciones.noLeidasPara(UniqueEntityId.desde(usuario)));

  it('le avisa al administrador, con cuándo salió y cuántas boletas; al cajero no', async () => {
    await TenantContext.run(NEGOCIO, () => handlerCon([ADMIN]).manejar(evento));

    const [aviso] = await avisosDe(ADMIN);
    expect(aviso.titulo).toBe('Un envío al SII quedó sin respuesta');
    expect(aviso.mensaje).toContain('Salió el 19-10 a las 14:05 con 3 boletas');
    expect(aviso.mensaje).toContain('revísalo con el SII desde el Resumen');
    expect(aviso.tipo.codigo).toBe('envio_en_duda');
    expect(await avisosDe(CAJERO)).toEqual([]);
  });

  it('el envío lo repite cada minuto mientras siga en duda: el aviso sale una vez por día', async () => {
    const handler = handlerCon([ADMIN]);
    await TenantContext.run(NEGOCIO, async () => {
      await handler.manejar(evento);
      await handler.manejar(evento);
      await handler.manejar(evento);
    });

    expect(await avisosDe(ADMIN)).toHaveLength(1);
  });

  /**
   * R1.2 del repaso fiscal: cada reintento de un rechazo es un sobre nuevo, y
   * la clave del aviso era el sobre. Tres horas de rechazos dejaban un aviso
   * por intento. Ahora la clave es el negocio y el tipo de problema.
   */
  it('el rechazo repetido en varias corridas, cada una con su sobre, deja UN aviso por día', async () => {
    const handler = handlerCon([ADMIN]);
    await TenantContext.run(NEGOCIO, async () => {
      for (let corrida = 1; corrida <= 12; corrida++) {
        await handler.manejar({ ...evento, aggregateId: `sobre-${corrida}`, rechazosSeguidos: 4, motivo: 'STATUS 7' });
      }
    });

    expect(await avisosDe(ADMIN)).toHaveLength(1);
  });

  it('los rechazos de boletas y de facturas son dos problemas, dos avisos', async () => {
    const handler = handlerCon([ADMIN]);
    await TenantContext.run(NEGOCIO, async () => {
      await handler.manejar({ ...evento, aggregateId: 'sobre-a', rechazosSeguidos: 4 });
      await handler.manejar({ ...evento, aggregateId: 'sobre-b', tipoSobre: 'dte', rechazosSeguidos: 4 });
    });

    expect(await avisosDe(ADMIN)).toHaveLength(2);
  });

  /**
   * R2.5 del repaso fiscal: la clave era solo el tipo de sobre, y un rechazo
   * avisado tapaba un rechazo por otra razón el mismo día.
   */
  it('un rechazo por otra razón el mismo día es otro aviso; el mismo motivo con otro detalle, no', async () => {
    const handler = handlerCon([ADMIN]);
    const rechazo = (aggregateId: string, motivo: string) =>
      handler.manejar({ ...evento, aggregateId, rechazosSeguidos: 4, motivo });
    await TenantContext.run(NEGOCIO, async () => {
      await rechazo('sobre-1', 'El SII rechazó el envío (al subir EnvioBOLETA_1.xml a certificación): STATUS 7: el esquema es inválido');
      await rechazo('sobre-2', 'El SII rechazó el envío (al subir EnvioBOLETA_2.xml a certificación): STATUS 7: otro detalle');
      await rechazo('sobre-3', 'El SII rechazó el envío (al subir EnvioBOLETA_3.xml a certificación): la firma del sobre no es válida');
    });

    const avisos = await avisosDe(ADMIN);
    expect(avisos).toHaveLength(2);
    expect(avisos.map((a) => a.mensaje).join(' ')).toContain('la firma del sobre no es válida');
  });

  it('el resumen del motivo es corto y estable: sin el paso, con el código si lo hay', () => {
    expect(resumenDelMotivo('El SII rechazó el envío (al subir EnvioDTE_9.xml a producción): STATUS 7: archivo malo')).toBe(
      'status-7',
    );
    expect(resumenDelMotivo('El SII rechazó el envío (al subir a.xml): el SII contestó el código 99, que no sabemos traducir')).toBe(
      'codigo-99',
    );
    expect(resumenDelMotivo('El SII rechazó el envío (al hablarle al canal de boleta en producción): El token no llegó o ya no sirve')).toBe(
      'el-token-no-llego-o',
    );
    expect(resumenDelMotivo(null)).toBe('sin-motivo');
  });

  it('el aviso de un envío de facturas dice facturas, no documentos', async () => {
    await TenantContext.run(NEGOCIO, () =>
      handlerCon([ADMIN]).manejar({ ...evento, tipoSobre: 'dte', cantidadDocumentos: 2, rechazosSeguidos: 4 }),
    );

    const [aviso] = await avisosDe(ADMIN);
    expect(aviso.mensaje).toContain('un envío con 2 facturas o notas');
  });

  it('dos sobres en duda son dos avisos: cada uno se revisa por separado', async () => {
    const handler = handlerCon([ADMIN]);
    await TenantContext.run(NEGOCIO, async () => {
      await handler.manejar({ ...evento, aggregateId: 'sobre-a' });
      await handler.manejar({ ...evento, aggregateId: 'sobre-b' });
    });

    expect(await avisosDe(ADMIN)).toHaveLength(2);
  });

  it('si el SII rechazó la subida varias veces, el aviso lo dice así y con lo que contestó (F4.5)', async () => {
    await TenantContext.run(NEGOCIO, () =>
      handlerCon([ADMIN]).manejar({ ...evento, rechazosSeguidos: 4, motivo: 'STATUS 7: el esquema del archivo es inválido' }),
    );

    const [aviso] = await avisosDe(ADMIN);
    expect(aviso.titulo).toBe('El SII no está recibiendo un envío');
    expect(aviso.mensaje).toContain('rechazó 4 veces seguidas un envío con 3 boletas');
    expect(aviso.mensaje).toContain('Dijo: STATUS 7');
    expect(aviso.tipo.codigo).toBe('envio_en_duda');
  });

  it('si el documento no se pudo firmar, el aviso lo dice así y dice qué hacer (F5.4)', async () => {
    await TenantContext.run(NEGOCIO, () =>
      handlerCon([ADMIN]).manejar({
        ...evento,
        cantidadDocumentos: 1,
        rechazosSeguidos: 4,
        motivo: 'Carga los folios de tu propio RUT y vuelve a emitir el documento.',
        noSeFirmo: true,
      }),
    );

    const [aviso] = await avisosDe(ADMIN);
    expect(aviso.titulo).toBe('Un documento no se pudo firmar');
    expect(aviso.mensaje).toContain('No pudimos firmar una boleta en 4 intentos, así que no salió al SII.');
    expect(aviso.mensaje).toContain('Carga los folios de tu propio RUT');
    expect(aviso.mensaje).not.toContain('rechazó');
  });

  it('lo que no se firma, en varias corridas y documentos, deja UN aviso por día y por causa (R1.2)', async () => {
    const handler = handlerCon([ADMIN]);
    const noFirmado = { ...evento, rechazosSeguidos: 4, noSeFirmo: true, causa: 'folios-de-otro-rut' };
    await TenantContext.run(NEGOCIO, async () => {
      for (let corrida = 1; corrida <= 10; corrida++) {
        await handler.manejar({ ...noFirmado, aggregateId: `documento-${corrida}` });
      }
      // Otra causa es otro aviso, y el rechazo del SII también: no se pisan.
      await handler.manejar({ ...noFirmado, aggregateId: 'documento-x', causa: 'certificado-o-folios' });
      await handler.manejar({ ...evento, aggregateId: 'sobre-z', rechazosSeguidos: 4 });
    });

    expect(await avisosDe(ADMIN)).toHaveLength(3);
  });

  it('lo que no se firma en boletas y en facturas, con la misma causa, son dos avisos (R2.5)', async () => {
    const handler = handlerCon([ADMIN]);
    const noFirmado = { ...evento, rechazosSeguidos: 4, noSeFirmo: true, causa: 'certificado-o-folios' };
    await TenantContext.run(NEGOCIO, async () => {
      await handler.manejar({ ...noFirmado, aggregateId: 'boleta-1' });
      await handler.manejar({ ...noFirmado, aggregateId: 'factura-1', tipoSobre: 'dte', cantidadDocumentos: 1 });
    });

    const avisos = await avisosDe(ADMIN);
    expect(avisos).toHaveLength(2);
    expect(avisos.map((a) => a.mensaje)).toContainEqual(expect.stringContaining('No pudimos firmar una factura o nota'));
  });
});
