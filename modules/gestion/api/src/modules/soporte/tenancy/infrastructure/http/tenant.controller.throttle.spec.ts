import { TenantController } from './tenant.controller';

/**
 * LAS PREGUNTAS PÚBLICAS SOBRE NEGOCIOS TIENEN TOPE POR IP.
 *
 * `por-subdominio` contesta el identificador de un negocio a quien sea, sin
 * sesión: sin tope, sirve para recorrer nombres de a miles y armar la lista de
 * nuestros clientes. Se verifica la metadata porque el tope se pierde en
 * silencio si alguien reordena los decoradores.
 */
describe('TenantController · las preguntas públicas tienen tope', () => {
  const handler = (nombre: keyof TenantController) =>
    Object.getOwnPropertyDescriptor(TenantController.prototype, nombre)?.value as object;
  const guards = (nombre: keyof TenantController) =>
    (Reflect.getMetadata('__guards__', handler(nombre)) as unknown[] | undefined) ?? [];

  it('resolver un negocio por su dirección: 30 por minuto por IP', () => {
    expect(guards('resolverPorSubdominio').length).toBeGreaterThan(0);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler('resolverPorSubdominio'))).toBe(30);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler('resolverPorSubdominio'))).toBe(60_000);
  });

  it('preguntar si una dirección está libre también pasa por el guard (con el tope del módulo)', () => {
    expect(guards('consultarDisponibilidad').length).toBeGreaterThan(0);
  });
});
