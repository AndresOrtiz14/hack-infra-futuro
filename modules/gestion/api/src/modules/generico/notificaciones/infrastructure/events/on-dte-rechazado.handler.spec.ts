import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SIN_TENANT } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionInput, CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocio, DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { OnDteRechazadoHandler } from './on-dte-rechazado.handler';

class CorreoDePrueba extends CorreoPort {
  readonly enviados: CorreoASalir[] = [];

  enviar(correo: CorreoASalir): Promise<void> {
    this.enviados.push(correo);
    return Promise.resolve();
  }

  estaConfigurado(): boolean {
    return true;
  }
}

class DuenoDePrueba extends DuenoDelNegocioPort {
  buscar(): Promise<DuenoDelNegocio | null> {
    return Promise.resolve({ correo: 'dueno@negocio.cl', nombreNegocio: 'Minimarket', subdominio: 'mini' });
  }

  administradoresActivos(): Promise<string[]> {
    return Promise.resolve([]);
  }
}

/** Punto 2: el SII no aceptó una boleta, y el negocio se entera con el motivo y qué hacer. */
describe('OnDteRechazadoHandler', () => {
  const rechazo = (extra: Record<string, unknown> = {}) =>
    ({
      eventName: 'dte.rechazado',
      aggregateId: 'dte-1',
      occurredOn: new Date('2026-10-19T15:00:00Z'),
      documentoOrigenId: 'venta-1',
      tipoDte: 39,
      folio: 123,
      glosa: 'RUT del receptor inválido.',
      sobreId: 'sobre-9',
      ...extra,
    }) as never;

  /** La campana deja entrar el primer aviso de cada referencia, como `crearSiNoExiste`. */
  function armar() {
    const suscritos: string[] = [];
    const creados: CrearNotificacionInput[] = [];
    const bus = { subscribe: (nombre: string) => suscritos.push(nombre) } as unknown as DomainEventBus;
    const crear = {
      execute: (input: CrearNotificacionInput) => {
        const creada = !creados.some((c) => c.referenciaId === input.referenciaId);
        creados.push(input);
        return Promise.resolve({ id: 'aviso-1', creada });
      },
    } as unknown as CrearNotificacionUseCase;
    const correo = new CorreoDePrueba();
    return { handler: new OnDteRechazadoHandler(bus, crear, new DuenoDePrueba(), correo), suscritos, creados, correo };
  }

  it('se suscribe a dte.rechazado', () => {
    const { handler, suscritos } = armar();
    handler.onModuleInit();
    expect(suscritos).toEqual(['dte.rechazado']);
  });

  it('dice qué boleta, el motivo del SII y qué hacer; la referencia es el envío, para avisar una vez por sobre', async () => {
    const { handler, creados } = armar();

    await handler.manejar(rechazo());

    expect(creados).toEqual([
      {
        tenantId: SIN_TENANT,
        tipo: 'documento_rechazado',
        titulo: 'El SII no aceptó la boleta electrónica N° 123',
        mensaje:
          'El SII la devolvió: RUT del receptor inválido. Ábrela en Mis ventas para corregir los datos del cliente y mandarla de nuevo, o para anularla. Si hay más del mismo envío, las ves en Mis ventas con el filtro "No aceptadas por el SII".',
        datosContexto: { documentoOrigenId: 'venta-1', tipoDte: 39, folio: 123 },
        referenciaId: 'sii-rechazo:sobre-9',
      },
    ]);
  });

  it('dos boletas del mismo sobre rechazado llevan la misma referencia: la campana deja entrar una', async () => {
    const { handler, creados } = armar();
    await handler.manejar(rechazo());
    await handler.manejar(rechazo({ aggregateId: 'dte-2', folio: 124, documentoOrigenId: 'venta-2' }));
    expect(new Set(creados.map((c) => c.referenciaId))).toEqual(new Set(['sii-rechazo:sobre-9']));
  });

  it('sin motivo lo dice, y una nota de crédito manda a Notas de crédito', async () => {
    const { handler, creados } = armar();
    await handler.manejar(rechazo({ tipoDte: 61, glosa: null }));
    expect(creados[0].titulo).toBe('El SII no aceptó la nota de crédito N° 123');
    expect(creados[0].mensaje).toBe('El SII la devolvió, sin decir el motivo. Revísala en Notas de crédito.');
  });

  /**
   * POR CORREO AL DUEÑO (29-11-2026): una boleta que el SII no aceptó es una
   * venta que no llegó al SII, y en la campana solo la ve el que entra a la
   * aplicación.
   */
  describe('el correo al dueño', () => {
    it('le llega con el mismo aviso y un botón a Mis ventas', async () => {
      const { handler, correo } = armar();

      await handler.manejar(rechazo());

      expect(correo.enviados).toHaveLength(1);
      expect(correo.enviados[0]).toMatchObject({ para: 'dueno@negocio.cl', asunto: 'El SII no aceptó la boleta electrónica N° 123' });
      expect(correo.enviados[0].texto).toContain('RUT del receptor inválido');
      expect(correo.enviados[0].texto).toContain('https://mini.higestio.com/ventas');
    });

    it('uno por envío: las otras boletas del mismo sobre, y la doble entrega del bus, no repiten el correo', async () => {
      const { handler, correo } = armar();

      await handler.manejar(rechazo());
      await handler.manejar(rechazo({ aggregateId: 'dte-2', folio: 124, documentoOrigenId: 'venta-2' }));
      await handler.manejar(rechazo());

      expect(correo.enviados).toHaveLength(1);
    });

    it('la nota de crédito rechazada lleva a Notas de crédito', async () => {
      const { handler, correo } = armar();

      await handler.manejar(rechazo({ tipoDte: 61, sobreId: null }));

      expect(correo.enviados[0].texto).toContain('https://mini.higestio.com/notas-credito');
    });
  });
});
