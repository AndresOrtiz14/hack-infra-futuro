import { AuthController } from './auth.controller';
import { TokenAcceso } from '../../domain/value-objects/token-acceso.vo';

/**
 * LA SESIÓN TRAE EL NOMBRE DE LA PERSONA, para que el Resumen la salude por su
 * nombre ("Buenas noches, Carolina").
 *
 * Se lee de la base, como el correo: si lo cambian en Usuarios, el saludo
 * cambia sin tener que volver a entrar. Sin nombre cargado va `null`, y el
 * front saluda sin nombre.
 */
describe('AuthController · me trae el nombre de la persona', () => {
  const sesion = {
    usuarioId: '7f0e9a52-3c1d-4b8e-9a6f-2d5c8b1e4f30',
    tenantId: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
    esAdmin: true,
    modulos: [],
  } as unknown as TokenAcceso;

  function armarControlador(usuario: { nombre: string } | null) {
    const usuarios = {
      buscarPorId: () => Promise.resolve(usuario && { ...usuario, email: null, emailVerificadoEl: null }),
    };
    return new AuthController(
      null as never,
      null as never,
      usuarios as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    );
  }

  const me = (usuario: { nombre: string } | null) =>
    armarControlador(usuario).me({ user: sesion } as never);

  it('CON NOMBRE CARGADO lo devuelve, sin espacios de sobra', async () => {
    expect((await me({ nombre: '  Carolina Pérez ' })).nombre).toBe('Carolina Pérez');
  });

  it('SIN NOMBRE devuelve null, y no un texto vacío', async () => {
    expect((await me({ nombre: '' })).nombre).toBeNull();
    expect((await me({ nombre: '   ' })).nombre).toBeNull();
  });

  it('si el usuario ya no está en la base, también null', async () => {
    expect((await me(null)).nombre).toBeNull();
  });

  it('lo demás de la sesión sigue igual', async () => {
    const r = await me({ nombre: 'Carolina' });
    expect(r).toMatchObject({ usuarioId: sesion.usuarioId, tenantId: sesion.tenantId, esAdmin: true, correo: null, correoConfirmado: false });
  });
});
