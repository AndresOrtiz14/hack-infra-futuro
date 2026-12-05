import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { MODULOS_REQUERIDOS_KEY } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { PedidoAutomaticoController } from './pedido-automatico.controller';
import { ConfigurarPedidoAutomaticoUseCase } from '../../application/caf/configurar-pedido-automatico.use-case';
import { VerPedidosAutomaticosUseCase } from '../../application/caf/ver-pedidos-automaticos.use-case';

/** La traducción HTTP del pedido automático, y quién puede qué. */
describe('PedidoAutomaticoController', () => {
  function armar() {
    const ver = { execute: jest.fn().mockResolvedValue({ pedidos: [] }), deUnTipo: jest.fn().mockResolvedValue({ tipoDte: 39 }) };
    const configurar = { execute: jest.fn().mockResolvedValue(undefined) };
    const controller = new PedidoAutomaticoController(
      ver as unknown as VerPedidosAutomaticosUseCase,
      configurar as unknown as ConfigurarPedidoAutomaticoUseCase,
    );
    return { controller, ver, configurar };
  }

  it('la lista sale tal cual del caso de uso', async () => {
    const { controller, ver } = armar();

    expect(await controller.listar()).toEqual({ pedidos: [] });
    expect(ver.execute).toHaveBeenCalledWith(expect.any(Date));
  });

  it('guardar pasa el tipo de la ruta como número y devuelve la entrada de ese tipo, con el mismo reloj', async () => {
    const { controller, ver, configurar } = armar();

    const respuesta = await controller.guardar('39', { activo: true, cantidad: 300, cadaDias: 7 });

    expect(configurar.execute).toHaveBeenCalledWith({ tipoDte: 39, activo: true, cantidad: 300, cadaDias: 7 }, expect.any(Date));
    const [, reloj] = configurar.execute.mock.calls[0] as [unknown, Date];
    expect(ver.deUnTipo).toHaveBeenCalledWith(39, reloj);
    expect(respuesta).toEqual({ tipoDte: 39 });
  });

  it('si guardar falla, no devuelve nada a medias', async () => {
    const { controller, ver, configurar } = armar();
    configurar.execute.mockRejectedValue(Object.assign(new Error('fuera de rango'), { code: 'CANTIDAD_DE_FOLIOS_FUERA_DE_RANGO' }));

    await expect(controller.guardar('39', { activo: true, cantidad: 9000, cadaDias: 7 })).rejects.toMatchObject({
      code: 'CANTIDAD_DE_FOLIOS_FUERA_DE_RANGO',
    });
    expect(ver.deUnTipo).not.toHaveBeenCalled();
  });

  it('mirar pide Configuración o Fiscal; cambiar, además, ser administrador', () => {
    const guardsDe = (metodo: keyof PedidoAutomaticoController) => {
      const handler = Object.getOwnPropertyDescriptor(PedidoAutomaticoController.prototype, metodo)?.value as object;
      return (Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[] | undefined) ?? [];
    };

    expect(Reflect.getMetadata(MODULOS_REQUERIDOS_KEY, PedidoAutomaticoController)).toEqual(['config', 'fiscal']);
    expect(guardsDe('listar')).toEqual([]);
    expect(guardsDe('guardar')).toEqual([AdminGuard]);
  });
});
