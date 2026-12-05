import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocio, DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { OnCertificadoPorVencerHandler } from './on-certificado-por-vencer.handler';
import { CobroSinVentaEvent, OnCobroSinVentaHandler } from './on-cobro-sin-venta.handler';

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
  preguntas = 0;

  buscar(): Promise<DuenoDelNegocio | null> {
    this.preguntas += 1;
    return Promise.resolve({ correo: 'dueno@negocio.cl', nombreNegocio: 'Minimarket', subdominio: 'mini' });
  }

  administradoresActivos(): Promise<string[]> {
    return Promise.resolve([]);
  }
}

/** El bus de prueba guarda lo que se suscribe, para dispararlo a mano. */
function busDePrueba(): { bus: DomainEventBus; disparar: (evento: DomainEvent) => Promise<void> } {
  let suscrito: ((evento: DomainEvent) => Promise<void>) | null = null;
  const bus = {
    subscribe: (_nombre: string, manejar: (evento: DomainEvent) => Promise<void>) => {
      suscrito = manejar;
    },
  } as unknown as DomainEventBus;
  return { bus, disparar: (evento) => (suscrito === null ? Promise.resolve() : suscrito(evento)) };
}

const crearQueDice = (creada: { valor: boolean }) =>
  ({ execute: () => Promise.resolve({ id: 'aviso-1', creada: creada.valor }) }) as unknown as CrearNotificacionUseCase;

/**
 * LO CRÍTICO TAMBIÉN POR CORREO (auditoría 19-10-2026): el certificado que
 * vence y el cobro con tarjeta sin venta van al correo del dueño, una sola vez.
 */
describe('lo crítico también por correo', () => {
  it('el certificado por vencer va al correo con el enlace a la pestaña SII, y no se repite', async () => {
    const creada = { valor: true };
    const correo = new CorreoDePrueba();
    const dueno = new DuenoDePrueba();
    const { bus, disparar } = busDePrueba();
    const notificaciones = { existeReciente: () => Promise.resolve(false) } as unknown as NotificacionRepository;
    new OnCertificadoPorVencerHandler(bus, crearQueDice(creada), notificaciones, dueno, correo).onModuleInit();
    const evento = {
      eventName: 'certificado.por_vencer',
      aggregateId: 'cert-1',
      occurredOn: new Date(),
      rutContribuyente: '76.123.456-7',
      nivel: 7,
      diasParaVencer: 7,
    } as DomainEvent;

    await disparar(evento);
    creada.valor = false;
    await disparar(evento);

    expect(correo.enviados).toHaveLength(1);
    expect(correo.enviados[0].para).toBe('dueno@negocio.cl');
    expect(correo.enviados[0].texto).toContain('https://mini.higestio.com/configuracion?pestana=sii');
    expect(dueno.preguntas).toBe(1);
  });

  it('el cobro sin venta va al correo con el enlace a la caja, solo la primera vez', async () => {
    const creada = { valor: true };
    const correo = new CorreoDePrueba();
    const { bus } = busDePrueba();
    const handler = new OnCobroSinVentaHandler(bus, crearQueDice(creada), new DuenoDePrueba(), correo);
    const evento: CobroSinVentaEvent = {
      eventName: 'pago-pos.cobro-sin-venta',
      aggregateId: 'intento-1',
      occurredOn: new Date(),
      intentoId: 'intento-1',
      ventaId: 'venta-1',
      monto: 12_990,
    };

    await handler.manejar(evento);
    creada.valor = false;
    await handler.manejar(evento);

    expect(correo.enviados).toHaveLength(1);
    expect(correo.enviados[0].asunto).toBe('Se cobraron $12.990 con tarjeta y la venta no quedó hecha');
    expect(correo.enviados[0].texto).toContain('https://mini.higestio.com/caja');
  });
});
