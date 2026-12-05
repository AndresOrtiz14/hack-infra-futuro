import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { InMemoryNotificacionRepository } from '../persistence/in-memory/in-memory-notificacion.repository';
import { OnEventoDeOutboxFracasadoHandler } from './on-evento-de-outbox-fracasado.handler';

/**
 * LA TAREA QUE FALLÓ LLEGA A LA CAMPANA EN PALABRAS DEL NEGOCIO.
 *
 * Antes el dueño leía "comprobante.emitido", "CAF" y "DTE 39", y una bandeja de
 * tareas fracasadas que no está en su menú. Ahora se le dice qué papel no
 * salió, por qué y qué hacer; y lo que no se reconoce no se muestra crudo.
 */
describe('OnEventoDeOutboxFracasadoHandler', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';

  let notificaciones: InMemoryNotificacionRepository;

  function busConHandler(): DomainEventBus {
    notificaciones = new InMemoryNotificacionRepository();
    const bus = new DomainEventBus();
    new OnEventoDeOutboxFracasadoHandler(
      bus,
      new CrearNotificacionUseCase(notificaciones, { publish: jest.fn().mockResolvedValue(undefined) }),
      notificaciones,
    ).onModuleInit();
    return bus;
  }

  const fracaso = (
    motivo: string,
    intentos = 10,
    extra: { codigo?: string | null; eventoOriginal?: string } = {},
  ) => ({
    eventName: 'outbox.evento-fracasado',
    aggregateId: 'fila-7',
    occurredOn: new Date(),
    eventoOriginal: extra.eventoOriginal ?? 'comprobante.emitido',
    motivo,
    intentos,
    ...(extra.codigo !== undefined ? { codigo: extra.codigo } : {}),
  });

  const avisosDelNegocio = () =>
    TenantContext.run(NEGOCIO, async () =>
      (await notificaciones.noLeidasPara(UniqueEntityId.desde('un-administrador'))).map((n) => ({
        tipo: n.tipo.codigo,
        titulo: n.titulo,
        mensaje: n.mensaje,
        referenciaId: n.referenciaId,
      })),
    );

  it('sin folios: dice qué papel no salió al SII, que hay que cargar folios y que esa venta se puede emitir después', async () => {
    const bus = busConHandler();

    await TenantContext.run(NEGOCIO, () =>
      bus.publishStrict(fracaso('No hay un CAF vigente para el tipo de DTE 39')),
    );

    expect(await avisosDelNegocio()).toEqual([
      {
        tipo: 'sistema',
        titulo: 'Una boleta no salió al SII: se acabaron los folios',
        mensaje:
          'La venta quedó guardada y cobrada, pero sin su documento electrónico. ' +
          'Carga folios nuevos y después emítela en Mis ventas con "Emitir la boleta ahora": ' +
          'no se pierde. Las ventas que vengan saldrán solas con su documento.',
        // La referencia sigue siendo la fila MÁS el intento: cada rendición suena.
        referenciaId: 'fila-7:intento-10',
      },
    ]);
  });

  it('sin certificado: dice qué papel no salió y que hay que subir el certificado', async () => {
    const bus = busConHandler();

    await TenantContext.run(NEGOCIO, () =>
      bus.publishStrict(fracaso('El certificado digital venció el 01-10-2026 (tipo de DTE 33)')),
    );

    const [aviso] = await avisosDelNegocio();
    expect(aviso.titulo).toBe('Una factura no salió al SII: revisa el certificado digital');
    expect(aviso.mensaje).toBe(
      'La venta quedó guardada y cobrada, pero sin su documento electrónico: ' +
        'el certificado digital no está subido o venció. Súbelo de nuevo.',
    );
  });

  it('un motivo que no se reconoce no se muestra crudo: dice cuántas veces y a quién escribir', async () => {
    const bus = busConHandler();

    await TenantContext.run(NEGOCIO, () =>
      bus.publishStrict(fracaso('ECONNRESET socket hang up', 3)),
    );

    const [aviso] = await avisosDelNegocio();
    expect(aviso.titulo).toBe('Algo no se terminó de guardar');
    expect(aviso.mensaje).toBe(
      'El sistema lo intentó 3 veces y no pudo. ' +
        'Si vuelve a pasar, escríbenos a contacto@higestio.com y lo revisamos contigo.',
    );
    expect(aviso.mensaje).not.toMatch(/ECONNRESET|comprobante\.emitido|bandeja/);
  });

  /**
   * POR EL CÓDIGO, NO POR EL TEXTO (R1.6 del repaso fiscal, 02-12-2026). El
   * aviso buscaba la palabra "folio" en el motivo: la nota que espera su
   * factura ("no tiene folio") y el folio de la caja que no vale terminaban en
   * "se acabaron los folios", y la factura frenada por sus actividades en
   * "Algo no se terminó de guardar". Ninguno decía qué hacer.
   */
  describe('decide por el código del error', () => {
    const avisoDe = async (motivo: string, codigo: string, eventoOriginal?: string) => {
      const bus = busConHandler();
      await TenantContext.run(NEGOCIO, () => bus.publishStrict(fracaso(motivo, 10, { codigo, eventoOriginal })));
      const [aviso] = await avisosDelNegocio();
      return aviso;
    };

    it('la nota que espera que el SII acepte su factura no dice que se acabaron los folios', async () => {
      const aviso = await avisoDe(
        'Todavía no podemos hacer una nota sobre ese documento: el SII no lo ha aceptado o no tiene folio. Si es de hoy, prueba en unos minutos.',
        'REFERENCIA_DTE_NO_RESUELTA',
        'nota-credito.emitida',
      );

      expect(aviso.titulo).toBe('Una nota de crédito no salió al SII: el documento que corrige no está aceptado');
      expect(aviso.mensaje).toContain('no puede salir hasta que el SII acepte el documento que corrige');
      expect(`${aviso.titulo} ${aviso.mensaje}`).not.toMatch(/se acabaron los folios|Carga folios/);
    });

    it('el folio de la caja que no vale no manda a cargar folios', async () => {
      const aviso = await avisoDe('El folio 3 no está apartado para esta caja.', 'FOLIO_DE_LA_CAJA_NO_VALE');

      expect(aviso.titulo).toBe('Una boleta de la caja no salió al SII: su folio no se puede usar');
      expect(aviso.mensaje).toContain('Escríbenos a contacto@higestio.com');
      expect(`${aviso.titulo} ${aviso.mensaje}`).not.toMatch(/se acabaron los folios|Carga folios/);
    });

    it('la factura frenada por sus actividades dice que se eligen hasta 4 en Configuración', async () => {
      const aviso = await avisoDe(
        'Faltan datos del negocio para el SII: el SII acepta hasta 4 códigos de actividad económica, de hasta 6 cifras; ' +
          'elige los principales de tu negocio y la factura sale sola. Complétalos en Configuración, pestaña SII.',
        'DATOS_EMISOR_INVALIDOS',
      );

      expect(aviso.titulo).toBe('Un documento no salió al SII: revisa los datos de tu negocio');
      expect(aviso.mensaje).toContain('hasta 4');
      expect(aviso.mensaje).toContain('Configuración, pestaña SII');
    });

    it('sin folios, por su código, sigue diciendo que se carguen folios', async () => {
      const aviso = await avisoDe('No quedan folios vigentes de boletas (DTE 39)', 'SIN_CAF_VIGENTE');

      expect(aviso.titulo).toBe('Una boleta no salió al SII: se acabaron los folios');
    });

    it('con un código que no conoce, el texto del motivo ya no manda', async () => {
      const aviso = await avisoDe('El folio no calza con nada', 'ALGO_NUEVO');

      expect(aviso.titulo).toBe('Algo no se terminó de guardar');
    });
  });
});
