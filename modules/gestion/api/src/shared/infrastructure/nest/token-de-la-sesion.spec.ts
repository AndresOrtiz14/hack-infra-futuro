import { tokenDeLaSesion } from './token-de-la-sesion';

/**
 * La cabecera `Authorization` la leen el middleware y la estrategia de sesión
 * con esta misma función. Lo que acá se acepta lo aceptan las dos; lo que acá
 * se rechaza no es sesión para ninguna.
 */
describe('tokenDeLaSesion', () => {
  it.each([
    ['Bearer abc.def.ghi', 'como la manda el front'],
    ['bearer abc.def.ghi', 'el esquema en minúscula'],
    ['BEARER abc.def.ghi', 'el esquema en mayúscula'],
    ['Bearer  abc.def.ghi', 'dos espacios'],
    ['Bearer\tabc.def.ghi', 'un tabulador'],
    ['  Bearer abc.def.ghi  ', 'espacios alrededor'],
  ])('"%s" trae el token (%s)', (cabecera) => {
    expect(tokenDeLaSesion(cabecera)).toBe('abc.def.ghi');
  });

  it.each([
    ['Bearer abc.def.ghi algo-más', 'texto después del token'],
    ['Bearer', 'el esquema solo'],
    ['Bearerabc.def.ghi', 'sin separación'],
    ['Basic abc.def.ghi', 'otro esquema'],
    ['abc.def.ghi', 'el token solo'],
    ['', 'vacía'],
  ])('"%s" no es una sesión (%s)', (cabecera) => {
    expect(tokenDeLaSesion(cabecera)).toBeNull();
  });

  it('lo que no es texto tampoco: sin cabecera, o repetida', () => {
    expect(tokenDeLaSesion(undefined)).toBeNull();
    expect(tokenDeLaSesion(['Bearer a', 'Bearer b'])).toBeNull();
  });
});
