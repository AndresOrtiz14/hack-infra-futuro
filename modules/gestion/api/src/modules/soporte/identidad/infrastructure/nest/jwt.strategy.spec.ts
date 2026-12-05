import { UnauthorizedException } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { JwtStrategy } from './jwt.strategy';

/**
 * El token de acceso se valida contra la base: además de "activo", que no sea
 * de antes del último cambio de clave, que sea de acceso, y que la petición
 * corra sobre el mismo negocio de la sesión.
 */
describe('JwtStrategy', () => {
  const TENANT = '22222222-2222-4222-8222-222222222222';
  const OTRO_TENANT = '33333333-3333-4333-8333-333333333333';

  function armar(cambioDeClave: Date | null) {
    const usuario = Usuario.crear({
      username: NombreUsuario.crear('cajero'),
      passwordHash: PasswordHash.crear('hash'),
    });
    if (cambioDeClave !== null) usuario.cambiarPasswordHash(PasswordHash.crear('hash-nuevo'), cambioDeClave);
    const estrategia = new JwtStrategy({ buscarPorId: () => Promise.resolve(usuario) } as never);
    const payload = (extra: Record<string, unknown>) => ({
      usuarioId: usuario.id.toString(),
      tenantId: TENANT,
      esAdmin: false,
      modulos: [],
      ...extra,
    });
    /** Valida como en una petición de verdad: con el negocio que abrió el middleware. */
    const validar = (extra: Record<string, unknown>, negocioDeLaPeticion: string = TENANT) =>
      TenantContext.run(negocioDeLaPeticion, () => estrategia.validate(payload(extra)));
    return { estrategia, payload, validar };
  }

  it('CAMBIAR LA CLAVE CORTA EL ACCESO firmado antes', async () => {
    const cambio = new Date('2026-10-03T12:00:00Z');
    const { validar } = armar(cambio);
    const segundo = Math.floor(cambio.getTime() / 1000);

    await expect(validar({ iat: segundo - 10 })).rejects.toThrow(UnauthorizedException);
    await expect(validar({ iat: segundo + 1 })).resolves.toBeDefined();
  });

  it('sin cambios de clave, los tokens de siempre siguen sirviendo', async () => {
    const { validar } = armar(null);
    await expect(validar({ iat: 1 })).resolves.toBeDefined();
  });

  it('un token de renovación no abre nada; uno sin "typ" (de antes) sí', async () => {
    const { validar } = armar(null);
    await expect(validar({ typ: 'renovacion', iat: 1 })).rejects.toThrow(UnauthorizedException);
    await expect(validar({ typ: 'acceso', iat: 1 })).resolves.toBeDefined();
    await expect(validar({ iat: 1 })).resolves.toBeDefined();
  });

  /**
   * LA SESIÓN DE UN NEGOCIO NO VALE SOBRE LA PETICIÓN DE OTRO (12-11-2026).
   *
   * El negocio de la petición lo abre `AuthContextMiddleware` y todo lo que
   * viene después filtra por él. Nadie lo comparaba con el de la sesión: si las
   * dos piezas no coincidían, la sesión se daba por buena igual y operaba, con
   * sus permisos, sobre los datos del otro negocio.
   */
  describe('el negocio de la sesión y el de la petición', () => {
    it('si la petición corre sobre OTRO negocio, la sesión no vale', async () => {
      const { validar } = armar(null);
      await expect(validar({ iat: 1 }, OTRO_TENANT)).rejects.toThrow(UnauthorizedException);
    });

    it('si la petición no corre sobre ningún negocio, tampoco', async () => {
      const { estrategia, payload } = armar(null);
      // Sin scope abierto el contexto devuelve el centinela, que no es de nadie.
      await expect(estrategia.validate(payload({ iat: 1 }))).rejects.toThrow(UnauthorizedException);
    });

    it('un token cuyo negocio no es un uuid no es de ningún negocio', async () => {
      const { validar } = armar(null);
      await expect(validar({ iat: 1, tenantId: 'la-empresa-del-vecino' }, 'la-empresa-del-vecino')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('el mismo negocio escrito de otra forma en un token viejo sigue siendo el mismo', async () => {
      const { validar } = armar(null);
      await expect(validar({ iat: 1, tenantId: TENANT.toUpperCase() })).resolves.toBeDefined();
    });

    it('y no se consulta la base por una sesión que no va a valer', async () => {
      const buscarPorId = jest.fn();
      const estrategia = new JwtStrategy({ buscarPorId } as never);
      const validar = TenantContext.run(OTRO_TENANT, () =>
        estrategia.validate({ usuarioId: 'u-1', tenantId: TENANT, esAdmin: true, modulos: [], iat: 1 }),
      );
      await expect(validar).rejects.toThrow(UnauthorizedException);
      expect(buscarPorId).not.toHaveBeenCalled();
    });
  });
});
