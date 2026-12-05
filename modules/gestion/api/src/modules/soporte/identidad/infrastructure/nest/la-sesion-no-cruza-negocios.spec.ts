import { JwtService } from '@nestjs/jwt';
import { Request, Response } from 'express';
import { AuthContextMiddleware } from '@shared/infrastructure/nest/auth-context.middleware';
import { secretoDeSesion } from '@shared/infrastructure/nest/secretos-jwt';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { JwtStrategy } from './jwt.strategy';

const MI_NEGOCIO = '11111111-1111-4111-8111-111111111111';
const NEGOCIO_AJENO = '22222222-2222-4222-8222-222222222222';
const YO = '33333333-3333-4333-8333-333333333333';

/** Lo que `passport` le cuelga a una estrategia para avisar cómo le fue. */
interface EstrategiaDePassport {
  success(sesion: { tenantId: string; esAdmin: boolean }): void;
  fail(motivo: unknown): void;
  error(error: unknown): void;
  authenticate(req: unknown, opciones: unknown): void;
}

interface Resultado {
  /** El negocio sobre el que quedó corriendo la petición. */
  negocioDeLaPeticion: string;
  /** La sesión que la estrategia dio por buena, o `null` si la rechazó. */
  sesion: { tenantId: string; esAdmin: boolean } | null;
}

/**
 * CON LA SESIÓN DE MI NEGOCIO NO QUEDO PARADO EN EL NEGOCIO DE OTRO.
 *
 * Corre las dos piezas de verdad, una detrás de la otra, como en una petición:
 * `AuthContextMiddleware` decide el negocio y, adentro de ese contexto,
 * `JwtStrategy` (con `passport-jwt`) decide si la sesión vale.
 *
 * El 12-11-2026 una auditoría mostró que bastaba escribir `bearer` en
 * minúscula, o poner dos espacios, para que el middleware no viera el token y
 * tomara el negocio del `X-Tenant`, mientras la estrategia aceptaba la sesión
 * con sus permisos de administrador. Cada pieza tenía sus tests y los dos
 * estaban verdes: lo que no existía era un test con las dos juntas.
 *
 * LA REGLA: o la sesión se rechaza, o la petición corre sobre el negocio de la
 * sesión. Nunca una sesión aceptada sobre el negocio de otro.
 */
describe('la sesión de un negocio no opera sobre otro', () => {
  const entornoOriginal = process.env.NODE_ENV;
  const secretoOriginal = process.env.JWT_SECRET;

  beforeEach(() => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'secreto-solo-de-esta-prueba-0123456789abcdef';
  });

  afterEach(() => {
    process.env.NODE_ENV = entornoOriginal;
    if (secretoOriginal === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secretoOriginal;
  });

  /** El usuario existe, activo y administrador, SOLO en mi negocio. */
  const usuarios = {
    buscarPorId: () =>
      Promise.resolve(
        TenantContext.currentTenantId() === MI_NEGOCIO
          ? { activo: true, esAdmin: true, modulosPermitidos: [{ clave: 'config' }], aceptaSesionFirmadaEl: () => true }
          : null,
      ),
  };

  const miToken = () =>
    new JwtService({ secret: secretoDeSesion() }).sign({
      usuarioId: YO,
      tenantId: MI_NEGOCIO,
      esAdmin: true,
      typ: 'acceso',
    });

  /** Una petición con mi sesión escrita como diga `authorization`, pidiendo el negocio ajeno por `X-Tenant`. */
  function atender(authorization: string): Promise<Resultado> {
    const jwt = new JwtService({ secret: secretoDeSesion() });
    const req = {
      headers: { authorization, 'x-tenant': NEGOCIO_AJENO, host: 'api.higestio.com' },
      query: {},
    };
    return new Promise((resolver) => {
      void new AuthContextMiddleware(jwt).use(req as unknown as Request, {} as Response, () => {
        const negocioDeLaPeticion = TenantContext.currentTenantId();
        const estrategia = new JwtStrategy(usuarios as never) as unknown as EstrategiaDePassport;
        estrategia.success = (sesion) => resolver({ negocioDeLaPeticion, sesion });
        estrategia.fail = () => resolver({ negocioDeLaPeticion, sesion: null });
        estrategia.error = () => resolver({ negocioDeLaPeticion, sesion: null });
        estrategia.authenticate(req, {});
      });
    });
  }

  it('la cabecera como la manda el front: la sesión vale y la petición corre sobre MI negocio', async () => {
    const { negocioDeLaPeticion, sesion } = await atender(`Bearer ${miToken()}`);
    expect(sesion).toMatchObject({ tenantId: MI_NEGOCIO, esAdmin: true });
    expect(negocioDeLaPeticion).toBe(MI_NEGOCIO);
  });

  it.each([
    ['bearer en minúscula', (t: string) => `bearer ${t}`],
    ['BEARER en mayúscula', (t: string) => `BEARER ${t}`],
    ['dos espacios', (t: string) => `Bearer  ${t}`],
    ['un tabulador', (t: string) => `Bearer\t${t}`],
  ])('con %s el X-Tenant ajeno no manda: la petición corre sobre MI negocio', async (_nombre, cabecera) => {
    const { negocioDeLaPeticion, sesion } = await atender(cabecera(miToken()));
    expect(negocioDeLaPeticion).toBe(MI_NEGOCIO);
    expect(sesion).toMatchObject({ tenantId: MI_NEGOCIO });
  });

  it('con texto después del token la sesión no vale', async () => {
    const { sesion } = await atender(`Bearer ${miToken()} y-algo-más`);
    expect(sesion).toBeNull();
  });

  it('sin token no hay sesión, aunque el X-Tenant diga el negocio que sea', async () => {
    const { negocioDeLaPeticion, sesion } = await atender('');
    expect(sesion).toBeNull();
    // Es el camino del login: la empresa se dice, y sin clave no se entra.
    expect(negocioDeLaPeticion).toBe(NEGOCIO_AJENO);
  });

  /**
   * La regla entera, sobre toda forma de escribir la cabecera que se nos
   * ocurrió. Si mañana aparece otra, se agrega acá: lo que no puede pasar con
   * ninguna es una sesión aceptada sobre el negocio ajeno.
   */
  it.each([
    (t: string) => `Bearer ${t}`,
    (t: string) => `bearer ${t}`,
    (t: string) => `BeArEr ${t}`,
    (t: string) => `Bearer  ${t}`,
    (t: string) => `Bearer\t${t}`,
    (t: string) => `Bearer \t ${t}`,
    (t: string) => ` Bearer ${t}`,
    (t: string) => `Bearer ${t} `,
    (t: string) => `Bearer ${t} extra`,
    (t: string) => `Bearer ${t}\textra`,
    (t: string) => `Bearer extra ${t}`,
    (t: string) => `x Bearer ${t}`,
    (t: string) => `Bearer${t}`,
    (t: string) => `Token ${t}`,
    (t: string) => t,
  ])('forma %#: o se rechaza, o corre sobre el negocio de la sesión', async (cabecera) => {
    const { negocioDeLaPeticion, sesion } = await atender(cabecera(miToken()));
    if (sesion !== null) {
      expect(negocioDeLaPeticion).toBe(sesion.tenantId);
      expect(negocioDeLaPeticion).toBe(MI_NEGOCIO);
    }
  });
});
