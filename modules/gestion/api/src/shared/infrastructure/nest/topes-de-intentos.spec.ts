import { tope, topesApagados } from './topes-de-intentos';

/**
 * `THROTTLE_OFF` apaga los topes en la suite, y en producción no apaga nada:
 * puesto por error en Railway, dejaba el login sin tope sin que nadie lo notara.
 */
describe('topes de intentos por IP', () => {
  it('en producción THROTTLE_OFF se ignora', () => {
    const produccion = { NODE_ENV: 'production', THROTTLE_OFF: 'true' };
    expect(topesApagados(produccion)).toBe(false);
    expect(tope(10, produccion)).toBe(10);
  });

  it('fuera de producción THROTTLE_OFF=true sí los apaga (la suite e2e)', () => {
    const pruebas = { NODE_ENV: 'test', THROTTLE_OFF: 'true' };
    expect(topesApagados(pruebas)).toBe(true);
    expect(tope(10, pruebas)).toBeGreaterThan(1000);
  });

  it('sin la variable, el tope es el declarado', () => {
    expect(tope(30, { NODE_ENV: 'development' })).toBe(30);
  });
});
