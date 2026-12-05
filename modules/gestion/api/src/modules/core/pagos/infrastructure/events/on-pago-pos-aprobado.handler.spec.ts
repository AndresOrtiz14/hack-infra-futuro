import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { ErrorDefinitivoDeEvento } from '@shared/infrastructure/outbox/error-definitivo-de-evento';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import {
  CompletarVentaDelCobroOutput,
  CompletarVentaDelCobroUseCase,
} from '../../application/cobros/completar-venta-del-cobro.use-case';
import { OnPagoPosAprobadoHandler } from './on-pago-pos-aprobado.handler';

const LOCAL = '7f000000-0000-4000-8000-0000000000b1';
const USUARIO = '7f000000-0000-4000-8000-0000000000d1';
const INTENTO = '7f000000-0000-4000-8000-000000000001';

describe('OnPagoPosAprobadoHandler', () => {
  const aviso = (cambios: Record<string, unknown> = {}) =>
    ({
      eventName: 'pago-pos.aprobado',
      aggregateId: INTENTO,
      occurredOn: new Date('2026-09-16T15:00:00Z'),
      intentoId: INTENTO,
      ventaId: '7f000000-0000-4000-8000-00000000000a',
      terminalId: '7f000000-0000-4000-8000-0000000000c1',
      sucursalId: LOCAL,
      usuarioId: USUARIO,
      monto: 12_990,
      ...cambios,
    }) as never;

  function armar(salida: CompletarVentaDelCobroOutput = { resultado: 'completada', ventaId: 'venta-1' }) {
    const contextos: Array<{ local: string | null; usuario: string | null }> = [];
    const completar = {
      execute: jest.fn(() => {
        const alcance = SucursalContext.actual();
        contextos.push({
          local: alcance !== null && alcance.tipo === 'una' ? alcance.sucursalId : null,
          usuario: UsuarioContext.actual(),
        });
        return Promise.resolve(salida);
      }),
    };
    const handler = new OnPagoPosAprobadoHandler(
      new DomainEventBus(),
      completar as unknown as CompletarVentaDelCobroUseCase,
    );
    return { handler, completar, contextos };
  }

  it('completa la venta en el local y con el usuario del intento, aunque el aviso llegue sin pedido', async () => {
    const { handler, completar, contextos } = armar();

    await handler.manejar(aviso());

    expect(completar.execute).toHaveBeenCalledWith({ intentoId: INTENTO });
    expect(contextos).toEqual([{ local: LOCAL, usuario: USUARIO }]);
  });

  it('el cobro de prueba de una máquina (sin venta) no completa nada', async () => {
    const { handler, completar } = armar();

    await handler.manejar(aviso({ ventaId: null }));

    expect(completar.execute).not.toHaveBeenCalled();
  });

  it('la venta que quedó en la bandeja no rompe la entrega: ya está avisada y anotada', async () => {
    const { handler } = armar({ resultado: 'en_bandeja', motivo: 'La venta se anuló mientras el cliente pagaba.' });

    await expect(handler.manejar(aviso())).resolves.toBeUndefined();
  });

  /**
   * La boleta salió y la plata no entró a la caja: reintentar solo no lo
   * arregla (falta configurar algo), así que el buzón se rinde, avisa con el
   * motivo y el administrador puede reencolarlo cuando lo resuelva.
   */
  it('el cobro que no entró a la caja fracasa el evento, con el motivo para la campana', async () => {
    const { handler } = armar({
      resultado: 'cobro_sin_caja',
      motivo: 'La boleta salió, pero el cobro de $12.990 no entró a la caja: Configura a qué cuenta va el débito.',
    });

    await expect(handler.manejar(aviso())).rejects.toBeInstanceOf(ErrorDefinitivoDeEvento);
  });
});
