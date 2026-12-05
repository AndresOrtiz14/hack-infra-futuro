import { ExecutionContext, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '@shared/infrastructure/nest/public.decorator';
import { AuthController } from '@modules/identidad/infrastructure/http/auth.controller';
import { VigenciaDelPlanCache } from '../vigencia-del-plan.cache';
import { PlanVigenteGuard } from './plan-vigente.guard';

/**
 * TODO `/auth` PASA SIN PLAN, también lo que se agregue mañana.
 *
 * Entrar, renovar la sesión, recuperar la clave, confirmar el correo y pedirlo
 * de nuevo tienen que funcionar con el negocio vencido: sin eso el dueño no
 * puede ni entrar a pagar (O2-RF4). La marca va en la CLASE y no ruta por
 * ruta a propósito, para que una ruta nueva de `AuthController` (como
 * `POST /auth/reenviar-confirmacion`) quede permitida sin que nadie se acuerde.
 *
 * Se prueba con el `Reflector` de verdad sobre el controller de verdad: si
 * alguien saca la marca de la clase, cada ruta de auth que escribe falla acá.
 */
describe('PlanVigenteGuard · las rutas de /auth', () => {
  const vencido = { estadoDe: () => Promise.resolve('solo_lectura') } as unknown as VigenciaDelPlanCache;
  // El Reflector de verdad, pero sordo a `@Public()`: casi todo /auth es
  // público, y así lo que se prueba es la marca del plan y no esa otra.
  const reflector = new Reflector();
  const sinPublica = {
    getAllAndOverride: (clave: string, objetivos: Parameters<Reflector['getAllAndOverride']>[1]) =>
      clave === IS_PUBLIC_KEY ? undefined : reflector.getAllAndOverride<unknown>(clave, objetivos),
  } as unknown as Reflector;
  const guard = new PlanVigenteGuard(sinPublica, vencido);

  const METODOS: Partial<Record<RequestMethod, string>> = {
    [RequestMethod.POST]: 'POST',
    [RequestMethod.PUT]: 'PUT',
    [RequestMethod.PATCH]: 'PATCH',
    [RequestMethod.DELETE]: 'DELETE',
  };

  /** Las rutas del controller que escriben, leídas de la metadata que deja Nest. */
  const prototipo = AuthController.prototype as unknown as Record<string, unknown>;
  const rutasQueEscriben = Object.getOwnPropertyNames(prototipo)
    .map((nombre) => ({ nombre, handler: prototipo[nombre] }))
    .filter(
      (candidato): candidato is { nombre: string; handler: () => unknown } =>
        typeof candidato.handler === 'function' && Reflect.getMetadata(PATH_METADATA, candidato.handler) !== undefined,
    )
    .map(({ nombre, handler }) => ({
      nombre,
      handler,
      metodo: METODOS[Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod],
    }))
    .filter((ruta): ruta is { nombre: string; handler: () => unknown; metodo: string } => ruta.metodo !== undefined);

  it('hay rutas de auth que escriben (si no, este test no probaría nada)', () => {
    expect(rutasQueEscriben.length).toBeGreaterThan(3);
  });

  it.each(rutasQueEscriben.map((r) => [r.nombre, r]))(
    '%s pasa con el negocio en modo consulta y la sesión puesta',
    async (_nombre, ruta) => {
      const contexto = {
        getType: () => 'http',
        getHandler: () => ruta.handler,
        getClass: () => AuthController,
        switchToHttp: () => ({ getRequest: () => ({ method: ruta.metodo, user: { tenantId: 't-vencido' } }) }),
      } as unknown as ExecutionContext;

      await expect(guard.canActivate(contexto)).resolves.toBe(true);
    },
  );

  it('una ruta nueva sin marca propia en AuthController también pasa: la marca es de la clase', async () => {
    // Un handler recién escrito, sin ningún decorador propio.
    const reenviarConfirmacion = (): void => undefined;
    const contexto = {
      getType: () => 'http',
      getHandler: () => reenviarConfirmacion,
      getClass: () => AuthController,
      switchToHttp: () => ({ getRequest: () => ({ method: 'POST', user: { tenantId: 't-vencido' } }) }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(contexto)).resolves.toBe(true);
  });
});
