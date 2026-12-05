/**
 * La regla es una sola: en producción, sin secreto configurado, no se arranca.
 *
 * Se prueba la función y no el bootstrap entero, por lo mismo que `main.spec.ts`:
 * lo que importa es la REGLA, no el cableado.
 */
describe('secretos JWT · sin secreto en producción no se arranca', () => {
  const envOriginal = { ...process.env };

  afterEach(() => {
    process.env = { ...envOriginal };
    jest.resetModules();
  });

  /** Reimporta el módulo con el entorno actual. Mismo helper que `main.spec.ts`. */
  function cargar() {
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('./secretos-jwt') as typeof import('./secretos-jwt');
  }

  it('en producción, sin JWT_SECRET, tira en vez de firmar con el de desarrollo', () => {
    // Con `'dev-secret'`, que está en este repositorio, cualquiera se arma un
    // token con el tenantId que quiera y entra al negocio que quiera.
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    const { secretoDeSesion } = cargar();

    expect(() => secretoDeSesion()).toThrow(/JWT_SECRET/);
  });

  it('en producción, sin JWT_REFRESH_SECRET, tampoco', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_REFRESH_SECRET;
    const { secretoDeRenovacion } = cargar();

    expect(() => secretoDeRenovacion()).toThrow(/JWT_REFRESH_SECRET/);
  });

  it('una variable declarada pero vacía cuenta como ausente', () => {
    // El caso del secreto rotado a medias: la variable existe, el valor no.
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = '   ';
    const { secretoDeSesion } = cargar();

    expect(() => secretoDeSesion()).toThrow(/JWT_SECRET/);
  });

  it('con la variable puesta, en producción arranca y usa ese valor', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'el-secreto-de-verdad';
    const { secretoDeSesion } = cargar();

    expect(secretoDeSesion()).toBe('el-secreto-de-verdad');
  });

  it('fuera de producción, sin variable, sigue el valor de desarrollo', () => {
    // Es lo que hace que `npm start` y la suite e2e anden sin configurar nada.
    process.env.NODE_ENV = 'development';
    delete process.env.JWT_SECRET;
    delete process.env.JWT_REFRESH_SECRET;
    const { secretoDeSesion, secretoDeRenovacion } = cargar();

    expect(secretoDeSesion()).toBe('dev-secret');
    expect(secretoDeRenovacion()).toBe('dev-refresh-secret');
  });
});
