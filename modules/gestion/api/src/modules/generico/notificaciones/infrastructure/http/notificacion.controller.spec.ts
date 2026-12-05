import { UnauthorizedException } from '@nestjs/common';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import type { TokenAcceso } from '@modules/identidad/domain/value-objects/token-acceso.vo';
import { NotificacionController } from './notificacion.controller';

// Stub genérico: acá solo importa de dónde saca el controller el usuario, no
// la lógica de los casos de uso.
const stubUseCase = () => ({ execute: jest.fn(), pagina: jest.fn() });

describe('NotificacionController · el usuario sale de la sesión (#88)', () => {
  const construirController = () => {
    const crear = stubUseCase();
    const listar = stubUseCase();
    const marcarLeida = stubUseCase();
    const marcarTodas = stubUseCase();
    const controller = new NotificacionController(
      crear as any,
      listar as any,
      marcarLeida as any,
      marcarTodas as any,
    );
    return { controller, listar, marcarLeida, marcarTodas };
  };

  it('lista la bandeja del usuario de la sesión', async () => {
    const { controller, listar } = construirController();
    await UsuarioContext.run('usuario-sesion', () => controller.listarNoLeidasDeUsuario({}));
    expect(listar.execute).toHaveBeenCalledWith({ usuarioId: 'usuario-sesion', esAdmin: false, sucursalId: null });
  });

  it('la campana con tope pide la página de la bandeja de la sesión', async () => {
    const { controller, listar } = construirController();
    await UsuarioContext.run('usuario-sesion', () => controller.paginaDeNoLeidas({ limite: 50, saltar: 50 }, {}));
    expect(listar.pagina).toHaveBeenCalledWith({
      usuarioId: 'usuario-sesion',
      esAdmin: false,
      sucursalId: null,
      limite: 50,
      saltar: 50,
    });
  });

  it('marca leída una notificación a nombre del usuario de la sesión', async () => {
    const { controller, marcarLeida } = construirController();
    await UsuarioContext.run('usuario-sesion', () => controller.marcarNotificacionLeida('notif-1', {}));
    expect(marcarLeida.execute).toHaveBeenCalledWith({
      id: 'notif-1',
      usuarioId: 'usuario-sesion',
      esAdmin: false,
      sucursalId: null,
    });
  });

  it('marca todas leídas solo para el usuario de la sesión', async () => {
    const { controller, marcarTodas } = construirController();
    await UsuarioContext.run('usuario-sesion', () => controller.marcarTodasComoLeidas({}));
    expect(marcarTodas.execute).toHaveBeenCalledWith({ usuarioId: 'usuario-sesion', esAdmin: false, sucursalId: null });
  });

  it('dice si administra (del token) y en qué local está parado (de la request)', async () => {
    const { controller, listar } = construirController();
    const req = { user: { esAdmin: true } as TokenAcceso };
    await UsuarioContext.run('dueno', () =>
      SucursalContext.runEn('local-2', () => controller.listarNoLeidasDeUsuario(req)),
    );
    expect(listar.execute).toHaveBeenCalledWith({ usuarioId: 'dueno', esAdmin: true, sucursalId: 'local-2' });
  });

  it('mirando todos los locales no filtra por local', async () => {
    const { controller, listar } = construirController();
    await UsuarioContext.run('dueno', () =>
      SucursalContext.run({ tipo: 'consolidado' }, () => controller.listarNoLeidasDeUsuario({ user: { esAdmin: true } as TokenAcceso })),
    );
    expect(listar.execute).toHaveBeenCalledWith({ usuarioId: 'dueno', esAdmin: true, sucursalId: null });
  });

  it('sin usuario en la sesión responde 401 y no consulta nada', () => {
    const { controller, listar } = construirController();
    expect(() => UsuarioContext.run(null, () => controller.listarNoLeidasDeUsuario({}))).toThrow(UnauthorizedException);
    expect(listar.execute).not.toHaveBeenCalled();
  });
});
