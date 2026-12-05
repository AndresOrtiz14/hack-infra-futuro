import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocio, DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { InMemoryNotificacionRepository } from '../persistence/in-memory/in-memory-notificacion.repository';
import { OnPedidoAutomaticoDeFoliosHandler } from './on-pedido-automatico-de-folios.handler';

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
  administradoresActivos(): Promise<string[]> {
    return Promise.resolve([]);
  }
}

/**
 * EL DUEÑO SE ENTERA DE LO QUE EL SISTEMA PIDIÓ SOLO AL SII, y de cuándo no
 * pudo. En español de Chile, con tuteo y sin guiones largos.
 */
describe('OnPedidoAutomaticoDeFoliosHandler', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  const PEDIDOS = {
    eventName: 'folios.pedidos_solos',
    aggregateId: 'pedido-39',
    occurredOn: new Date('2026-10-11T03:40:00.000Z'),
    tipoDte: 39,
    cantidad: 300,
    desde: 1201,
    hasta: 1500,
  };
  const FALLO = {
    eventName: 'folios.pedido_automatico_fallo',
    aggregateId: 'pedido-39',
    occurredOn: new Date('2026-10-11T03:40:00.000Z'),
    tipoDte: 39,
    motivo: 'Contribuyente no registra Verificación de Actividades.',
    detenido: false,
  };

  const DUENO: DuenoDelNegocio = { correo: 'claudio@minimarket.cl', nombreNegocio: 'Minimarket Don Claudio', subdominio: 'donclaudio' };

  let notificaciones: InMemoryNotificacionRepository;
  let correo: CorreoAnotado;

  function armar(dueno: DuenoDelNegocio | null = DUENO) {
    notificaciones = new InMemoryNotificacionRepository();
    correo = new CorreoAnotado();
    const bus = new DomainEventBus();
    const handler = new OnPedidoAutomaticoDeFoliosHandler(
      bus,
      new CrearNotificacionUseCase(notificaciones, { publish: jest.fn().mockResolvedValue(undefined) }),
      new DuenoFijo(dueno),
      correo,
    );
    handler.onModuleInit();
    return { bus, handler };
  }

  const avisos = () =>
    TenantContext.run(NEGOCIO, async () =>
      (await notificaciones.noLeidasPara(UniqueEntityId.desde('un-administrador'))).map((n) => ({
        tipo: n.tipo.codigo,
        titulo: n.titulo,
        mensaje: n.mensaje,
      })),
    );

  it('folios pedidos: dice cuántos y qué rango, con los miles a la chilena', async () => {
    const { bus } = armar();

    await TenantContext.run(NEGOCIO, () => bus.publish([PEDIDOS]));

    expect(await avisos()).toEqual([
      {
        tipo: 'folios_pedidos_solos',
        titulo: 'Pedimos folios de boleta al SII',
        mensaje: 'Pedimos 300 folios de boleta al SII: del 1.201 al 1.500.',
      },
    ]);
  });

  it('un fallo: el motivo del SII y que se vuelve a intentar mañana', async () => {
    const { bus } = armar();

    await TenantContext.run(NEGOCIO, () => bus.publish([FALLO]));

    expect(await avisos()).toEqual([
      {
        tipo: 'pedido_de_folios_fallido',
        titulo: 'No pudimos pedir folios de boleta al SII',
        mensaje:
          'No pudimos pedir folios de boleta al SII: Contribuyente no registra Verificación de Actividades. ' +
          'Lo volvemos a intentar mañana.',
      },
    ]);
  });

  it('al detenerse: que dejamos de pedir solos y cómo destrabarlo', async () => {
    const { bus } = armar();

    const detenido = { ...FALLO, tipoDte: 61, detenido: true };

    await TenantContext.run(NEGOCIO, () => bus.publish([detenido]));

    expect(await avisos()).toEqual([
      {
        tipo: 'pedido_de_folios_fallido',
        titulo: 'Dejamos de pedir folios de nota de crédito solos',
        mensaje:
          'Dejamos de pedir folios de nota de crédito solos después de 3 intentos fallidos: Contribuyente no registra ' +
          'Verificación de Actividades. Revísalo y vuelve a guardar el pedido automático en Configuración, SII.',
      },
    ]);
  });

  it('el mismo evento por los dos caminos (rápido y buzón, con la fecha como texto) deja un solo aviso', async () => {
    const { handler } = armar();

    await TenantContext.run(NEGOCIO, async () => {
      await handler.avisarPedido(PEDIDOS);
      await handler.avisarPedido(JSON.parse(JSON.stringify(PEDIDOS)) as typeof PEDIDOS);
      await handler.avisarFallo(FALLO);
      await handler.avisarFallo(JSON.parse(JSON.stringify(FALLO)) as typeof FALLO);
    });

    expect((await avisos()).map((aviso) => aviso.tipo)).toEqual(['folios_pedidos_solos', 'pedido_de_folios_fallido']);
  });

  it('ningún aviso trae voseo, emojis ni guiones largos', async () => {
    const { bus } = armar();

    const detenido = { ...FALLO, detenido: true, occurredOn: new Date('2026-10-14T03:40:00.000Z') };
    const sinCargar = { ...detenido, rangoAsignado: true, desde: 1, hasta: 300, occurredOn: new Date('2026-10-15T03:40:00.000Z') };

    await TenantContext.run(NEGOCIO, () => bus.publish([PEDIDOS, FALLO, detenido, sinCargar]));

    const texto = [
      ...(await avisos()).map((aviso) => `${aviso.titulo} ${aviso.mensaje}`),
      ...correo.enviados.map((enviado) => enviado.texto),
    ].join(' ');
    expect(texto).toContain('reobteniendo el folio');
    expect(texto).not.toMatch(/—|–|\p{Extended_Pictographic}/u);
    expect(texto).not.toMatch(/\b(revisalo|volvé|guardá|tenés|podés|bajalos|cargalos)\b/i);
  });

  /**
   * EL SII YA ASIGNÓ UN RANGO QUE NO QUEDÓ CARGADO. El aviso dice qué hacer,
   * porque nadie más lo va a hacer.
   */
  it('rango asignado sin cargar: dice cuál, cómo bajarlo y que dejamos de pedir', async () => {
    const { bus } = armar();
    const sinCargar = {
      ...FALLO,
      motivo: 'el SII autorizó los folios pero no entregó el archivo (error)',
      detenido: true,
      rangoAsignado: true,
      desde: 1201,
      hasta: 1500,
    };

    await TenantContext.run(NEGOCIO, () => bus.publish([sinCargar]));

    expect(await avisos()).toEqual([
      {
        tipo: 'pedido_de_folios_fallido',
        titulo: 'El SII asignó folios de boleta que no quedaron cargados',
        mensaje:
          'El SII ya asignó los folios de boleta del 1.201 al 1.500, pero no quedaron cargados: el SII autorizó los ' +
          'folios pero no entregó el archivo (error). Bájalos desde el sitio del SII, en Timbraje electrónico, ' +
          'reobteniendo el folio, y cárgalos en Configuración, SII. Dejamos de pedir folios de boleta solos hasta ' +
          'que vuelvas a guardar el pedido automático.',
      },
    ]);
  });

  it('si no se alcanzó a saber el rango, dice que puede que el SII lo haya asignado', async () => {
    const { bus } = armar();
    const sinRango = { ...FALLO, motivo: 'se cortó la comunicación con el SII', detenido: true, rangoAsignado: true, desde: null, hasta: null };

    await TenantContext.run(NEGOCIO, () => bus.publish([sinRango]));

    expect((await avisos())[0].mensaje).toMatch(/^Puede que el SII ya haya asignado un rango de folios de boleta, pero/);
  });

  describe('por correo', () => {
    it('cada fallo le llega al dueño, con el enlace a la pestaña SII', async () => {
      const { bus } = armar();

      await TenantContext.run(NEGOCIO, () => bus.publish([FALLO]));

      expect(correo.enviados).toHaveLength(1);
      expect(correo.enviados[0]).toMatchObject({
        para: 'claudio@minimarket.cl',
        asunto: 'No pudimos pedir folios de boleta al SII',
      });
      expect(correo.enviados[0].texto).toContain('Lo volvemos a intentar mañana.');
      expect(correo.enviados[0].texto).toContain('https://donclaudio.higestio.com/configuracion?pestana=sii');
    });

    it('también el detenido y el del rango sin cargar', async () => {
      const { bus } = armar();
      const detenido = { ...FALLO, detenido: true, occurredOn: new Date('2026-10-13T03:40:00.000Z') };
      const sinCargar = {
        ...FALLO,
        detenido: true,
        rangoAsignado: true,
        desde: 1201,
        hasta: 1500,
        occurredOn: new Date('2026-10-14T03:40:00.000Z'),
      };

      await TenantContext.run(NEGOCIO, () => bus.publish([detenido, sinCargar]));

      expect(correo.enviados.map((enviado) => enviado.asunto)).toEqual([
        'Dejamos de pedir folios de boleta solos',
        'El SII asignó folios de boleta que no quedaron cargados',
      ]);
      expect(correo.enviados[1].texto).toContain('Timbraje electrónico');
    });

    it('"pedimos 300 folios" queda solo en la campana', async () => {
      const { bus } = armar();

      await TenantContext.run(NEGOCIO, () => bus.publish([PEDIDOS]));

      expect(await avisos()).toHaveLength(1);
      expect(correo.enviados).toEqual([]);
    });

    it('el mismo fallo entregado dos veces manda un solo correo', async () => {
      const { handler } = armar();

      await TenantContext.run(NEGOCIO, async () => {
        await handler.avisarFallo(FALLO);
        await handler.avisarFallo(JSON.parse(JSON.stringify(FALLO)) as typeof FALLO);
      });

      expect(correo.enviados).toHaveLength(1);
    });

    it('sin correo del dueño, o si el correo falla, el aviso queda en la campana igual', async () => {
      const sinDueno = armar(null);
      await TenantContext.run(NEGOCIO, () => sinDueno.handler.avisarFallo(FALLO));
      expect(await avisos()).toHaveLength(1);
      expect(correo.enviados).toEqual([]);

      const conFalla = armar();
      correo.falla = true;
      await expect(TenantContext.run(NEGOCIO, () => conFalla.handler.avisarFallo(FALLO))).resolves.toBeUndefined();
      expect(await avisos()).toHaveLength(1);
    });

    it('lo que escribe el SII va escapado en el correo', async () => {
      const { bus } = armar();

      const conHtml = { ...FALLO, motivo: '<b>no</b> & "otra"' };

      await TenantContext.run(NEGOCIO, () => bus.publish([conHtml]));

      expect(correo.enviados[0].html).toContain('&lt;b&gt;no&lt;/b&gt; &amp; &quot;otra&quot;');
      expect(correo.enviados[0].html).not.toContain('<b>no</b>');
    });
  });
});
