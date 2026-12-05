import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { ComprobanteEmitidoHandler } from './comprobante-emitido.handler';

/**
 * QUIÉN EMITE AL SII Y QUIÉN NO, negocio por negocio.
 *
 * Es una regla comercial antes que técnica. Cada cliente compra su certificado
 * y sus folios cuando puede, así que siempre van a convivir negocios que ya
 * emiten con negocios que todavía no.
 *
 * Antes el único interruptor era una variable del servidor. Encenderla ponía a
 * emitir a TODOS: cada venta de un negocio sin certificado ni folios dejaba un
 * reintento en el outbox que no podía salir bien nunca, y le mostraba a su
 * dueño el error de un trámite que jamás hizo.
 */
describe('ComprobanteEmitidoHandler, quién emite', () => {
  /** Una venta completa: lo que le llega al handler cuando alguien cobra. */
  const ventaConBoleta = {
    aggregateId: 'venta-1',
    tipoDocumento: 'boleta',
    snapshot: {
      fechaEmision: new Date('2026-08-08T00:00:00Z'),
      afecto: true,
      receptor: {
        rut: { valor: '12345678-9' },
        razonSocial: 'Juan Perez',
        giro: 'Ventas',
        direccion: 'Calle 1',
        comuna: 'Santiago',
        ciudad: 'Santiago',
      },
      totales: {
        netoGravado: { pesos: 1000 },
        exento: { pesos: 0 },
        iva: { pesos: 190 },
        total: { pesos: 1190 },
      },
      formaPago: { valor: 'contado' },
      lineas: [],
    },
  };

  /** Un bus de mentira: guarda a qué se suscribieron y deja dispararlo. */
  function busFalso() {
    const suscriptores = new Map<string, (evento: unknown) => Promise<void>>();
    return {
      bus: { subscribe: (nombre: string, fn: never) => suscriptores.set(nombre, fn) } as unknown as DomainEventBus,
      disparar: (nombre: string, evento: unknown) => suscriptores.get(nombre)!(evento),
    };
  }

  const emisionQueDice = (encendida: boolean): EmisionDelNegocioPort => ({
    estaEncendida: async () => encendida,
  });

  it('EL NEGOCIO QUE NO TIENE LA EMISIÓN ENCENDIDA NO EMITE NADA', async () => {
    const emitirDte = { execute: jest.fn() };
    const { bus, disparar } = busFalso();
    const handler = new ComprobanteEmitidoHandler(bus, emitirDte as never, emisionQueDice(false));
    handler.onModuleInit();

    await disparar('comprobante.emitido', ventaConBoleta);

    expect(emitirDte.execute).not.toHaveBeenCalled();
  });

  it('el que sí la tiene encendida emite', async () => {
    const emitirDte = { execute: jest.fn().mockResolvedValue(undefined) };
    const { bus, disparar } = busFalso();
    const handler = new ComprobanteEmitidoHandler(bus, emitirDte as never, emisionQueDice(true));
    handler.onModuleInit();

    await disparar('comprobante.emitido', ventaConBoleta);

    expect(emitirDte.execute).toHaveBeenCalled();
  });

  it('tampoco emite sus notas de crédito', async () => {
    // La nota sigue al documento: si el negocio no emite boletas, tampoco tiene
    // sentido que salga una nota electrónica anulando una que no existe.
    const emitirDte = { execute: jest.fn() };
    const { bus, disparar } = busFalso();
    const handler = new ComprobanteEmitidoHandler(bus, emitirDte as never, emisionQueDice(false));
    handler.onModuleInit();

    await disparar('nota-credito.emitida', {
      aggregateId: 'nota-1',
      referencia: { tipoDocumento: 'boleta', folioOriginal: 1, fecha: '2026-08-08', codRef: 1 },
      motivo: 'devolución',
    });

    expect(emitirDte.execute).not.toHaveBeenCalled();
  });

  it('sin el puerto se comporta como antes, para no romper lo que ya existía', async () => {
    const emitirDte = { execute: jest.fn().mockResolvedValue(undefined) };
    const { bus, disparar } = busFalso();
    const handler = new ComprobanteEmitidoHandler(bus, emitirDte as never);
    handler.onModuleInit();

    await disparar('comprobante.emitido', ventaConBoleta);

    expect(emitirDte.execute).toHaveBeenCalled();
  });
});
