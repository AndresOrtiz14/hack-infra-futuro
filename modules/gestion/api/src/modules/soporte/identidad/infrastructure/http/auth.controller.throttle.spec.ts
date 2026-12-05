import { AuthController } from './auth.controller';

/**
 * Que el login esté limitado es una decisión que se pierde fácil: alcanza con
 * que alguien reordene los decoradores o mueva el endpoint a otro controller
 * para que el tope desaparezca EN SILENCIO. Nada falla, nada avisa, y la
 * puerta queda abierta para probar claves de a miles.
 *
 * Por eso se verifica la metadata en vez del comportamiento: el límite real se
 * evalúa al definir la clase (el decorador lee el env var ahí), así que no se
 * puede prender y apagar dentro de una suite.
 */
describe('AuthController · el login está limitado', () => {
  it('el handler de login declara un tope de intentos', () => {
    const metadata = Reflect.getMetadata(
      // La clave lleva el nombre del throttler ('default') pegado al final.
      'THROTTLER:LIMITdefault',
      AuthController.prototype.login,
    ) as unknown;

    expect(metadata).toBeDefined();
  });

  it('el handler tiene el guard que hace valer ese tope', () => {
    // Declarar el límite sin el guard no limita nada: son dos piezas y las dos
    // tienen que estar.
    const guards = Reflect.getMetadata('__guards__', AuthController.prototype.login) as
      | unknown[]
      | undefined;

    expect(guards).toBeDefined();
    expect((guards ?? []).length).toBeGreaterThan(0);
  });

  it('pedir de nuevo el enlace del correo está limitado a 3 cada 10 minutos, POR USUARIO', () => {
    // Cada pedido es un correo a una casilla: sin tope, el botón sirve para
    // llenarle la bandeja a alguien. Y cuenta por usuario, no por IP: en un
    // local todos salen por la misma.
    const handler = Object.getOwnPropertyDescriptor(AuthController.prototype, 'reenviarConfirmacion')?.value as object;
    const tracker = Reflect.getMetadata('THROTTLER:TRACKERdefault', handler) as (req: object) => string;

    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(3);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(10 * 60_000);
    expect((Reflect.getMetadata('__guards__', handler) as unknown[] | undefined)?.length).toBeGreaterThan(0);
    expect(tracker({ user: { usuarioId: 'rosa' }, ip: '200.1.1.1' })).toBe('rosa');
    expect(tracker({ user: { usuarioId: 'pedro' }, ip: '200.1.1.1' })).toBe('pedro');
  });

  it('renovar el token NO está limitado', () => {
    // Es un pedido automático del navegador cada vez que expira el access
    // token: limitarlo cortaría la sesión de quien está trabajando.
    const metadata = Reflect.getMetadata(
      'THROTTLER:LIMITdefault',
      AuthController.prototype.refresh,
    ) as unknown;

    expect(metadata).toBeUndefined();
  });
});
