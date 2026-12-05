import { MercadoPagoOAuthAdapter } from './mercado-pago-oauth.adapter';
import { MercadoPagoConfig } from './mercado-pago.config';
import { MercadoPagoAplicacionConfig } from './mercado-pago-aplicacion.config';
import { EnlacesDeConexion } from '../conexiones/enlaces-de-conexion';
import { CredencialRechazadaException, ProveedorPosNoRespondeException } from '../../pagos.exceptions';

/**
 * El OAuth de Mercado Pago contra un `fetch` de mentira: ninguna llamada sale a
 * la red. Fija el contrato de la documentación (security/oauth): la dirección
 * de autorización, el canje del code y la renovación con refresh token.
 */
describe('MercadoPagoOAuthAdapter', () => {
  const fetchOriginal = global.fetch;
  const entornoOriginal = { ...process.env };
  const AHORA = new Date('2026-09-16T12:00:00.000Z');
  let llamadas: Array<{ url: string; init: RequestInit }>;
  let respuestas: Array<{ status: number; cuerpo: unknown } | 'corte'>;

  function adapter(): MercadoPagoOAuthAdapter {
    return new MercadoPagoOAuthAdapter(new MercadoPagoConfig(), new MercadoPagoAplicacionConfig(), new EnlacesDeConexion());
  }

  beforeEach(() => {
    process.env.MERCADOPAGO_CLIENT_ID = '4934588586838432';
    process.env.MERCADOPAGO_CLIENT_SECRET = 'secreto-de-higestio';
    process.env.API_URL_PUBLICA = 'https://api.higestio.com/api/';
    delete process.env.MERCADOPAGO_API_URL;
    llamadas = [];
    respuestas = [];
    global.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      llamadas.push({ url: String(url), init: init ?? {} });
      const siguiente = respuestas.shift() ?? { status: 500, cuerpo: {} };
      if (siguiente === 'corte') {
        throw new TypeError('fetch failed');
      }
      return new Response(JSON.stringify(siguiente.cuerpo), { status: siguiente.status });
    }) as typeof fetch;
  });

  afterEach(() => {
    global.fetch = fetchOriginal;
    process.env = { ...entornoOriginal };
  });

  it('la ida lleva el client id, el state y la vuelta registrada, sin el client secret', () => {
    const url = new URL(adapter().urlDeAutorizacion('estado-firmado'));

    expect(url.origin + url.pathname).toBe('https://auth.mercadopago.com/authorization');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: '4934588586838432',
      response_type: 'code',
      platform_id: 'mp',
      state: 'estado-firmado',
      redirect_uri: 'https://api.higestio.com/api/pagos-pos/conexiones/mercadopago/vuelta',
    });
    expect(url.toString()).not.toContain('secreto-de-higestio');
  });

  it('canjea el code por tokens, calcula cuándo vence y dice de qué cuenta es', async () => {
    respuestas.push(
      {
        status: 200,
        cuerpo: {
          access_token: 'APP_USR-4934588586838432-091612-token',
          token_type: 'bearer',
          expires_in: 15552000,
          scope: 'offline_access read write',
          user_id: 241983636,
          refresh_token: 'TG-refresh-1',
          public_key: 'APP_USR-publica',
          live_mode: true,
        },
      },
      { status: 200, cuerpo: { id: 241983636, nickname: 'TIENDADONCLAUDIO', email: 'claudio@correo.cl' } },
    );

    const concedida = await adapter().canjearCodigo('TG-code-123', AHORA);

    expect(concedida).toEqual({
      tokens: {
        accessToken: 'APP_USR-4934588586838432-091612-token',
        refreshToken: 'TG-refresh-1',
        venceEl: new Date(AHORA.getTime() + 15552000 * 1_000),
      },
      cuentaProveedorId: '241983636',
      cuenta: 'claudio@correo.cl',
    });
    const [canje, usuario] = llamadas;
    expect(canje.url).toBe('https://api.mercadopago.com/oauth/token');
    expect(canje.init.method).toBe('POST');
    expect(JSON.parse(canje.init.body as string)).toEqual({
      client_id: '4934588586838432',
      client_secret: 'secreto-de-higestio',
      grant_type: 'authorization_code',
      code: 'TG-code-123',
      redirect_uri: 'https://api.higestio.com/api/pagos-pos/conexiones/mercadopago/vuelta',
    });
    expect(usuario.url).toBe('https://api.mercadopago.com/users/me');
    expect((usuario.init.headers as Record<string, string>)['Authorization']).toBe(
      'Bearer APP_USR-4934588586838432-091612-token',
    );
  });

  it('si Mercado Pago no cuenta el nombre de la cuenta, la conexión igual sirve', async () => {
    respuestas.push(
      { status: 200, cuerpo: { access_token: 'APP_USR-x', refresh_token: 'TG-x', expires_in: 100, user_id: '55' } },
      { status: 403, cuerpo: {} },
    );

    const concedida = await adapter().canjearCodigo('TG-code', AHORA);

    expect(concedida.cuenta).toBeNull();
    expect(concedida.cuentaProveedorId).toBe('55');
  });

  it('renueva con el refresh token y se queda con el refresh token NUEVO', async () => {
    respuestas.push({
      status: 200,
      cuerpo: { access_token: 'APP_USR-2', refresh_token: 'TG-refresh-2', expires_in: 15552000, user_id: 1 },
    });

    const tokens = await adapter().renovar('TG-refresh-1', AHORA);

    expect(tokens.refreshToken).toBe('TG-refresh-2');
    expect(JSON.parse(llamadas[0].init.body as string)).toEqual({
      client_id: '4934588586838432',
      client_secret: 'secreto-de-higestio',
      grant_type: 'refresh_token',
      refresh_token: 'TG-refresh-1',
    });
  });

  it('un code o refresh token vencido o ya usado es un rechazo DEFINITIVO', async () => {
    respuestas.push({
      status: 400,
      cuerpo: {
        error: 'invalid_grant',
        message: "Error validating grant. Your authorization code or 'refresh_token' may be expired or it was already used.",
        status: 400,
      },
    });

    const error = await adapter().renovar('TG-usado', AHORA).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CredencialRechazadaException);
    expect((error as CredencialRechazadaException).definitiva).toBe(true);
    expect((error as Error).message).toBe(
      'El permiso de Mercado Pago venció o ya se usó. Vuelve a apretar "Conectar con Mercado Pago".',
    );
  });

  it('un corte de red no es un rechazo: es "no respondió"', async () => {
    respuestas.push('corte');

    await expect(adapter().renovar('TG-1', AHORA)).rejects.toThrow(ProveedorPosNoRespondeException);
  });

  it('las credenciales de HiGestio malas no se confunden con un permiso vencido del dueño', async () => {
    respuestas.push({ status: 400, cuerpo: { error: 'invalid_client' } });

    const error = await adapter().canjearCodigo('TG-code', AHORA).catch((e: unknown) => e);

    expect(error).not.toBeInstanceOf(CredencialRechazadaException);
    expect((error as Error).message).toContain('no está bien configurada en HiGestio');
  });

  it('sin client id o secret no está disponible; en producción además pide la dirección pública', () => {
    expect(adapter().disponible()).toBe(true);

    delete process.env.MERCADOPAGO_CLIENT_SECRET;
    expect(adapter().disponible()).toBe(false);

    process.env.MERCADOPAGO_CLIENT_SECRET = 'secreto';
    process.env.NODE_ENV = 'production';
    delete process.env.API_URL_PUBLICA;
    expect(adapter().disponible()).toBe(false);
  });
});
