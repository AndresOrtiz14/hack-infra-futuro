/**
 * EL ALTA PIDE EL CAPTCHA CUANDO ESTÁ ENCENDIDO — E2E HTTP (#141 de la lista del 29-11).
 *
 * Con `TURNSTILE_SECRET_KEY` puesta, `POST /tenants` sin la casilla marcada no
 * crea nada. Cloudflare se sustituye acá (no se sale a la red): acepta solo la
 * respuesta "humana". Sin la variable, el resto de las suites dan de alta como
 * siempre.
 */
import request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { cerrarApp, crearAppDePruebas } from './utils/app-de-pruebas';
import { SITEVERIFY_DE_TURNSTILE } from '@modules/tenancy/infrastructure/adapters/turnstile-verificacion-humana.adapter';

describe('El alta pide el captcha cuando está encendido — E2E HTTP', () => {
  let app: INestApplication;
  const fetchReal = global.fetch;
  const preguntas: Array<{ respuesta: string | null; ip: string | null }> = [];

  beforeAll(async () => {
    process.env.TURNSTILE_SECRET_KEY = 'clave-secreta-de-prueba';
    const falso = async (url: string | URL | Request, opciones?: RequestInit): Promise<Response> => {
      const destino = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      if (destino !== SITEVERIFY_DE_TURNSTILE) return fetchReal(url, opciones);
      const cuerpo = opciones?.body as URLSearchParams;
      preguntas.push({ respuesta: cuerpo.get('response'), ip: cuerpo.get('remoteip') });
      const vale = cuerpo.get('secret') === 'clave-secreta-de-prueba' && cuerpo.get('response') === 'humana';
      return new Response(JSON.stringify({ success: vale }), { status: 200 });
    };
    global.fetch = falso;
    app = (await crearAppDePruebas()).app;
  });

  afterAll(async () => {
    global.fetch = fetchReal;
    delete process.env.TURNSTILE_SECRET_KEY;
    await cerrarApp(app);
  });

  const sinSesion = () => request(app.getHttpServer() as Parameters<typeof request>[0]);
  const alta = (subdominio: string, extra: Record<string, unknown> = {}) =>
    sinSesion()
      .post('/tenants')
      .send({ nombre: 'Minimarket Los Aromos', subdominio, rubro: 'almacen', admin: { password: 'unaClaveLarga1' }, ...extra });

  it('sin la casilla, 409 VERIFICACION_HUMANA_FALLIDA y la dirección sigue libre', async () => {
    const respuesta = await alta('aromos-sin-casilla');

    expect(respuesta.status).toBe(409);
    expect((respuesta.body as { code?: string }).code).toBe('VERIFICACION_HUMANA_FALLIDA');
    const disponible = await sinSesion().get('/tenants/disponibilidad/aromos-sin-casilla');
    expect((disponible.body as { estado: string }).estado).toBe('libre');
  });

  it('con una respuesta que Cloudflare no acepta, tampoco', async () => {
    expect((await alta('aromos-robot', { captcha: 'robot' })).status).toBe(409);
  });

  it('con la casilla marcada, se crea, y a Cloudflare le llega la IP', async () => {
    preguntas.length = 0;

    expect((await alta('aromos-con-casilla', { captcha: 'humana' })).status).toBe(201);
    expect(preguntas).toHaveLength(1);
    expect(preguntas[0].respuesta).toBe('humana');
    expect(preguntas[0].ip).toEqual(expect.any(String));
  });
});
