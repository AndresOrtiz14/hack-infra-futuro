// Pruebas sin red: el modo grabado de punta a punta y el modo real con fetch simulado.
// Correr: npm run probar   (node --experimental-strip-types --test pruebas/)
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { fapro, payku, fintoc, croma, elevenlabs, higestio, juntarDatos, normalizarRut, slug, ultimosMeses } from '../src/index.ts';
import { leerGrabado } from '../src/base.ts';
import { NEGOCIOS_DE_PRUEBA } from '../src/negocios-de-prueba.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { armarExpediente, riesgo } from '../src/index.ts';
import type { OpcionesExpediente } from '../src/index.ts';

const VARIABLES = ['USE_MOCKS', 'MODO_FAPRO', 'MODO_PAYKU', 'MODO_FINTOC', 'MODO_CROMA', 'MODO_ELEVENLABS', 'FAPRO_EMAIL', 'FAPRO_PASSWORD', 'FAPRO_BASE_URL', 'FAPRO_SIMULADO_BASE_URL',
  'PAYKU_TOKEN_PUBLICO', 'FINTOC_SECRET_KEY', 'FINTOC_PUBLIC_KEY', 'CROMA_API_KEY', 'ELEVENLABS_API_KEY', 'ELEVENLABS_AGENT_ID', 'GRABAR',
  'MODO_HIGESTIO', 'HIGESTIO_API_URL', 'HIGESTIO_FINANCIAMIENTO_LLAVE'];
const fetchOriginal = globalThis.fetch;

function entorno(vars: Record<string, string>) {
  for (const v of VARIABLES) delete process.env[v];
  Object.assign(process.env, vars);
}

type Respuesta = { status?: number; body: unknown; headers?: Record<string, string> };
/** Reemplaza fetch: cada llamada pasa por `responder` y queda anotada. */
function simularFetch(responder: (url: string, init: RequestInit) => Respuesta) {
  const llamadas: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    llamadas.push({ url: String(url), init });
    const r = responder(String(url), init);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json', ...r.headers } });
  }) as typeof fetch;
  return llamadas;
}

const LOGIN_OK = { status: 'success', data: { accessToken: 'token-de-prueba', token: { expires_at: new Date(Date.now() + 9 * 3600_000).toISOString() } } };

afterEach(() => {
  globalThis.fetch = fetchOriginal;
  fapro.olvidarSesion();
  entorno({});
});

describe('modo grabado: la demo de punta a punta', () => {
  test('juntarDatos arma el perfil, el cruce y el checklist sin tocar la red', async () => {
    entorno({ USE_MOCKS: '1' });
    const llamadas = simularFetch(() => ({ status: 500, body: {} }));
    const d = await juntarDatos('76.543.210-k', { hoy: '2026-12-06', quienEntra: '11.111.111-1', declaradoMes: 8_000_000, valorUf: 39_500 });
    assert.equal(llamadas.length, 0);

    assert.deepEqual(d.perfil.accionistas.map((a) => [a.porcentaje, a.tipo, a.validado, a.sanciones]), [
      [55, 'persona', true, 0], [33, 'persona', true, 0], [12, 'empresa', true, 1],
    ]);
    assert.equal(d.identidades.acc_3.nombre, 'INVERSIONES DEL SUR LTDA.');
    assert.equal(d.identidades.acc_3.sancionesCmf.length, 1, 'el parecido de nombre no cuenta');
    const perfil = JSON.stringify(d.perfil);
    assert.ok(!perfil.includes('11111111') && !perfil.includes('CARLA') && !perfil.includes('76543210'), 'riesgo nunca recibe RUT ni nombres');

    assert.equal(d.perfil.rubro, 'alimentos');
    assert.equal(d.perfil.antiguedadMeses, 81);
    assert.equal(d.perfil.kyc.ok, true);
    assert.deepEqual(d.perfil.cobros!.ventasMes, [7.8, 5.0, 4.6, 5.1, 5.0, 5.2, 5.0, 5.1, 5.3, 7.0, 5.3, 5.6].map((x) => Math.round(x * 1e6)));
    assert.ok(d.perfil.cobros!.tasaAnulacion > 0 && d.perfil.cobros!.tasaAnulacion < 0.05);
    assert.ok(d.perfil.cobros!.concentracionTop1 > 0.1 && d.perfil.cobros!.concentracionTop1 < 0.2);
    assert.ok(d.perfil.cobros!.pctRecurrentes > 0.5 && d.perfil.cobros!.pctRecurrentes < 0.85);

    // El cruce de la duda 01: declaró $8 M, el SII dice $7,9 M, Payku $5,5 M; el resto es efectivo.
    const p = d.cruce.promedio;
    assert.equal(Math.round(p.sii / 100_000) / 10, 7.9);
    assert.equal(p.payku, 5_500_000);
    assert.equal(Math.round(p.sinPayku / 100_000) / 10, 2.4);
    assert.equal(Math.round(p.efectivoBanco! / 100_000) / 10, 2.4);
    assert.deepEqual(d.cruce.meses, ultimosMeses('2026-11', 12));

    assert.deepEqual(
      { ...d.hechos, ventas_uf_anual: typeof d.hechos.ventas_uf_anual },
      {
        inicio_actividades: true, antiguedad_meses: 81, f29_meses_declarados: 12, f29_periodos_faltantes: 0,
        sii_observaciones_vigentes: 0, deuda_tgr_sin_convenio_clp: 0, ventas_uf_anual: 'number', tiene_bien_raiz: false,
        cuenta_corriente_meses: 12, finanzas_separadas: true,
      },
    );
    assert.ok((d.hechos.ventas_uf_anual as number) > 1_900 && (d.hechos.ventas_uf_anual as number) < 2_100);

    assert.ok(Object.values(d.fuentes).every((f) => f.ok && f.source === 'mock' && !f.respaldo));
    assert.ok(d.traza.length >= 20);
    for (const e of d.traza) {
      assert.ok(['tool_call', 'tool_result'].includes(e.kind));
      assert.ok(!Number.isNaN(Date.parse(e.t)));
    }
  });

  test('si quien entra no es representante, kyc no pasa', async () => {
    entorno({ USE_MOCKS: '1' });
    const d = await juntarDatos('76543210-K', { hoy: '2026-12-06', quienEntra: '22.222.222-2' });
    assert.equal(d.perfil.kyc.ok, false);
  });

  test('las acciones en modo grabado dicen que son simuladas', async () => {
    entorno({ USE_MOCKS: '1' });
    const cobro = await payku.crearCobro({ orden: 'dudas-1', asunto: 'Aclarar dudas con el agente', monto: 4_990, email: 'carla@example.com' });
    assert.equal(cobro.ok, true);
    assert.equal(cobro.data!.simulado, true);
    assert.equal((await fintoc.crearIntentoDeConexion()).data!.simulado, true);
    assert.equal((await elevenlabs.tokenDeConversacion()).data!.usarGrabacion, true);
  });

  test('un RUT sin grabación falla claro', async () => {
    entorno({ USE_MOCKS: '1' });
    const r = await fapro.socios('12.345.678-5');
    assert.equal(r.ok, false);
    assert.match(r.error!, /no hay respuesta grabada en grabados\/fapro\/12345678-5\/socios\.json/);
  });
});

describe('modo real: credenciales, errores y respaldo', () => {
  test('sin credenciales usa lo grabado y dice por qué', async () => {
    entorno({ USE_MOCKS: '0' });
    const r = await fapro.socios('76543210-K');
    assert.equal(r.ok, true);
    assert.equal(r.source, 'mock');
    assert.equal(r.respaldo, 'faltan FAPRO_EMAIL, FAPRO_PASSWORD');
  });

  test('Fapro: un login para varias llamadas, con Bearer', async () => {
    entorno({ USE_MOCKS: '0', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x' });
    const llamadas = simularFetch((url) => {
      if (url.endsWith('/api/v1.0/login')) return { body: LOGIN_OK };
      if (url.includes('/company/socios')) return { body: { status: 'success', data: { Socios: [{ rut_socio: '1' }] } } };
      return { body: { status: 'success', data: [] } };
    });
    const a = await fapro.socios('76543210-K');
    const b = await fapro.deudaTgr('76543210-K');
    assert.equal(a.source, 'fapro');
    assert.equal(a.data!.length, 1);
    assert.deepEqual(b.data, []);
    assert.equal(llamadas.filter((l) => l.url.endsWith('/login')).length, 1);
    assert.equal((llamadas[1].init.headers as Record<string, string>).Authorization, 'Bearer token-de-prueba');
    assert.ok(llamadas[1].url.includes('rut=76543210-K'));
  });

  test('Fapro: lista las empresas conectadas (esa respuesta no trae status)', async () => {
    entorno({ USE_MOCKS: '0', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x' });
    const llamadas = simularFetch((url) => (url.endsWith('/login')
      ? { body: LOGIN_OK }
      : { body: { data: [{ identifier: '11111111-1', business_name: 'EMPRESA DE PRUEBA SPA', connected: 'true' }], pagination: { page: 0, total_pages: 1 } } }));
    const r = await fapro.listarEmpresas();
    assert.equal(r.source, 'fapro');
    assert.equal(r.data![0].identifier, '11111111-1');
    assert.ok(llamadas[1].url.includes('/api/v2/companies?page=0&page_size=500&connected=1'));
  });

  test('los errores no muestran el RUT de la ruta', async () => {
    entorno({ USE_MOCKS: '0', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x' });
    simularFetch((url) => (url.endsWith('/login') ? { body: LOGIN_OK } : { status: 404, body: { message: 'no SII-published sales tier' } }));
    const r = await fapro.categoria('12.345.678-5');
    assert.equal(r.ok, false);
    assert.match(r.error!, /empresas\/<rut>\/categoria/);
    assert.ok(!r.error!.includes('12345678'));
  });

  test('Fapro: status "error" con HTTP 200 es error, y cae a lo grabado', async () => {
    entorno({ USE_MOCKS: '0', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x' });
    simularFetch((url) => (url.endsWith('/login') ? { body: LOGIN_OK } : { body: { status: 'error', message: 'Empresa no encontrada' } }));
    const r = await fapro.socios('76543210-K');
    assert.equal(r.ok, true);
    assert.equal(r.source, 'mock');
    assert.match(r.respaldo!, /Empresa no encontrada/);
  });

  test('Fapro: con 401 pide un token nuevo una vez', async () => {
    entorno({ USE_MOCKS: '0', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x' });
    let socios = 0;
    const llamadas = simularFetch((url) => {
      if (url.endsWith('/login')) return { body: LOGIN_OK };
      socios++;
      return socios === 1 ? { status: 401, body: { message: 'Unauthenticated.' } } : { body: { status: 'success', data: { conectada: true } } };
    });
    const r = await fapro.estado('76543210-K');
    assert.equal(r.source, 'fapro');
    assert.equal(r.data!.conectada, true);
    assert.equal(llamadas.filter((l) => l.url.endsWith('/login')).length, 2);
  });

  test('Fapro: lo que ya respondió bien no se pide de nuevo; un error no se guarda y vincular lo borra (Danilo, 06-12)', async () => {
    // Una revisión pide lo mismo dos veces seguidas (juntar los datos y el expediente del analista), y la carpeta
    // tributaria sola tarda de 20 a 60 s.
    entorno({ USE_MOCKS: '0', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x' });
    let tgrCaido = true;
    const llamadas = simularFetch((url) => {
      if (url.endsWith('/login')) return { body: LOGIN_OK };
      if (url.includes('/create_from_password')) return { body: { status: 'success', data: { id: 1, business_name: 'EMPRESA DE PRUEBA SPA', rut: '76543210-K' } } };
      if (url.includes('/tgr/')) return tgrCaido ? { status: 500, body: { message: 'caído' } } : { body: { status: 'success', data: { tgr_certificate_debt_agreements: [] } } };
      if (url.includes('/estado')) return { body: { status: 'success', data: { conectada: true } } };
      return { body: { status: 'success', data: { Socios: [{ rut_socio: '1' }] } } };
    });
    const cuantas = (parte: string) => llamadas.filter((l) => l.url.includes(parte)).length;

    const [a, b] = await Promise.all([fapro.socios('76543210-K'), fapro.socios('76543210-K')]);
    const c = await fapro.socios('76.543.210-k');
    assert.equal(cuantas('/company/socios'), 1, 'tres pedidos, una llamada');
    assert.deepEqual([a, b, c].map((x) => [x.source, x.data!.length]), [['fapro', 1], ['fapro', 1], ['fapro', 1]]);
    a.data!.pop();
    assert.equal((await fapro.socios('76543210-K')).data!.length, 1, 'cada uno recibe su copia');

    await fapro.deudaTgr('76543210-K');
    tgrCaido = false;
    assert.equal((await fapro.deudaTgr('76543210-K')).source, 'fapro', 'el error no quedó guardado');
    assert.equal(cuantas('/tgr/'), 4, 'tres intentos con el 500 y uno bueno');

    await fapro.estado('76543210-K');
    await fapro.estado('76543210-K');
    assert.equal(cuantas('/estado'), 2, 'el estado de la conexión se pide siempre');

    await fapro.vincularConClave('76543210-K', 'clave-de-prueba');
    await fapro.socios('76543210-K');
    assert.equal(cuantas('/company/socios'), 2, 'vincular borra lo guardado');
  });

  test('Fapro: un 500 suelto se vuelve a preguntar; un 404 no (simulación de carga, 06-12)', async () => {
    // Con un 500 suelto en el representante, el modelo rechazaba a la pyme sin nota (G1) y la sesión así quedaba.
    entorno({ USE_MOCKS: '0', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x' });
    let caidas = 1;
    const llamadas = simularFetch((url) => {
      if (url.endsWith('/login')) return { body: LOGIN_OK };
      if (url.includes('/representante')) {
        if (caidas-- > 0) return { status: 500, body: { message: 'Server Error' } };
        return { body: { status: 'success', data: { representantes: [{ rut: '1-9', nombre: 'PERSONA INVENTADA' }] } } };
      }
      return { status: 404, body: { status: 'error', message: 'Empresa no encontrada en la cartera' } };
    });
    const r = await fapro.representantes('76543210-K');
    assert.equal(r.source, 'fapro', r.error);
    assert.equal(r.data!.length, 1);
    assert.equal(llamadas.filter((l) => l.url.includes('/representante')).length, 2, 'el 500 y el bueno');
    await fapro.socios('76543210-K');
    assert.equal(llamadas.filter((l) => l.url.includes('/socios')).length, 1, 'un 404 no se repite');
  });

  describe('Fapro mixto: solo los negocios de prueba van al Fapro simulado (Danilo, 06-12)', () => {
    const SIM = 'https://sim.example.test/fapro-simulado';
    const REAL = 'https://api.fapro.app';
    const rutPrueba = NEGOCIOS_DE_PRUEBA[0].rut;
    const sobre = (data: unknown) => ({ body: { status: 'success', data } });
    const responder = (url: string) => {
      if (url.endsWith('/api/v1.0/login')) return { body: { status: 'success', data: { accessToken: url.startsWith(SIM) ? 'token-simulado' : 'token-real', token: { expires_at: new Date(Date.now() + 9 * 3600_000).toISOString() } } } };
      if (url.includes('/api/v2/companies')) return { body: { data: [{ identifier: url.startsWith(SIM) ? 'SIM-1' : 'REAL-1' }] } };
      return sobre({ Socios: [{ rut_socio: '1' }] });
    };
    const cuerpo = (l: { init: RequestInit }) => l.init.body as string;
    const auth = (l: { init: RequestInit }) => (l.init.headers as Record<string, string>).Authorization;

    test('un negocio de prueba va al simulado con el login ficticio; otra empresa va al real con el login real', async () => {
      entorno({ USE_MOCKS: '0', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'clave-real', FAPRO_SIMULADO_BASE_URL: SIM });
      const llamadas = simularFetch(responder);
      await fapro.socios(rutPrueba);
      await fapro.socios('76543210-K');
      const logins = llamadas.filter((l) => l.url.endsWith('/login'));
      assert.deepEqual(logins.map((l) => l.url), [`${SIM}/api/v1.0/login`, `${REAL}/api/v1.0/login`]);
      assert.deepEqual(JSON.parse(cuerpo(logins[0])), { email: 'simulado@apta.local', password: 'simulado' });
      assert.deepEqual(JSON.parse(cuerpo(logins[1])), { email: 'demo@example.com', password: 'clave-real' });
      assert.ok(!llamadas.filter((l) => l.url.startsWith(SIM)).some((l) => cuerpo(l)?.includes('clave-real')), 'nada real viaja al simulado');
      const datos = llamadas.filter((l) => l.url.includes('/company/socios'));
      assert.ok(datos[0].url.startsWith(SIM) && datos[1].url.startsWith(REAL));
      assert.equal(auth(datos[0]), 'Bearer token-simulado', 'cada base con su token');
      assert.equal(auth(datos[1]), 'Bearer token-real');
    });

    test('un negocio de prueba no necesita la cuenta real', async () => {
      entorno({ USE_MOCKS: '0', FAPRO_SIMULADO_BASE_URL: SIM });
      simularFetch(responder);
      const r = await fapro.socios(rutPrueba);
      assert.equal(r.source, 'fapro');
      assert.equal(r.data!.length, 1);
    });

    test('olvidarSesion borra los dos tokens; cada base se loguea una sola vez', async () => {
      entorno({ USE_MOCKS: '0', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x', FAPRO_SIMULADO_BASE_URL: SIM });
      const llamadas = simularFetch(responder);
      await fapro.estado(rutPrueba); await fapro.estado(rutPrueba); await fapro.estado('76543210-K'); await fapro.estado('76543210-K');
      assert.equal(llamadas.filter((l) => l.url.endsWith('/login')).length, 2);
      fapro.olvidarSesion();
      await fapro.estado(rutPrueba); await fapro.estado('76543210-K');
      assert.equal(llamadas.filter((l) => l.url.endsWith('/login')).length, 4);
    });

    test('listarEmpresas junta la cartera real y la simulada; si una falla queda la otra; si fallan las dos, falla', async () => {
      entorno({ USE_MOCKS: '0', MODO_FAPRO: 'real', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x', FAPRO_SIMULADO_BASE_URL: SIM });
      simularFetch(responder);
      const ambas = await fapro.listarEmpresas();
      assert.deepEqual(ambas.data!.map((e) => e.identifier), ['REAL-1', 'SIM-1']);
      fapro.olvidarSesion();
      simularFetch((url) => (url.startsWith(SIM) ? { status: 500, body: {} } : responder(url)));
      assert.deepEqual((await fapro.listarEmpresas()).data!.map((e) => e.identifier), ['REAL-1']);
      fapro.olvidarSesion();
      simularFetch((url) => (url.startsWith(REAL) ? { status: 403, body: {} } : responder(url)));
      assert.deepEqual((await fapro.listarEmpresas()).data!.map((e) => e.identifier), ['SIM-1']);
      fapro.olvidarSesion();
      simularFetch(() => ({ status: 403, body: {} }));
      const ninguna = await fapro.listarEmpresas();
      assert.equal(ninguna.source === 'fapro' && ninguna.ok, false);
    });

    test('probarCuenta usa solo el Fapro real', async () => {
      entorno({ USE_MOCKS: '0', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x', FAPRO_SIMULADO_BASE_URL: SIM });
      const llamadas = simularFetch(responder);
      const r = await fapro.probarCuenta();
      assert.equal(r.source, 'fapro');
      assert.ok(llamadas.every((l) => l.url.startsWith(REAL)));
    });

    test('sin FAPRO_SIMULADO_BASE_URL nada cambia: todo va a FAPRO_BASE_URL con la cuenta real', async () => {
      entorno({ USE_MOCKS: '0', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'clave-real', FAPRO_BASE_URL: SIM });
      const llamadas = simularFetch(responder);
      await fapro.socios(rutPrueba);
      await fapro.socios('76543210-K');
      assert.ok(llamadas.every((l) => l.url.startsWith(SIM)));
      assert.equal(llamadas.filter((l) => l.url.endsWith('/login')).length, 1);
      assert.deepEqual(JSON.parse(cuerpo(llamadas[0])), { email: 'demo@example.com', password: 'clave-real' });
      entorno({ USE_MOCKS: '0', FAPRO_PASSWORD: 'x' });
      assert.equal((await fapro.socios('76543210-K')).respaldo, 'faltan FAPRO_EMAIL');
    });
  });

  test('Payku: si el cobro real falla, falla (con plata no hay respaldo)', async () => {
    entorno({ USE_MOCKS: '0', PAYKU_TOKEN_PUBLICO: 'tkpu-prueba' });
    simularFetch(() => ({ body: { status: 'failed', message_error: 'invalid email' } }));
    const r = await payku.crearCobro({ orden: 'x1', asunto: 'Aclarar dudas', monto: 4_990, email: 'malo' });
    assert.equal(r.ok, false);
    assert.equal(r.source, 'payku');
    assert.match(r.error!, /invalid email/);
  });

  test('Payku: crea el cobro y lee de a 4.000 por página', async () => {
    entorno({ USE_MOCKS: '0', PAYKU_TOKEN_PUBLICO: 'tkpu-prueba' });
    const uno = (i: number) => ({ id: `t${i}`, status: 'success', created_at: '2026-11-10 10:00:00', email: 'a@example.com', amount: 1000, order: `o${i}`, subject: 's' });
    const llamadas = simularFetch((url, init) => {
      if (init.method === 'POST') return { body: { status: 'register', id: 'trx123', url: 'https://des.payku.cl/pagar/trx123' } };
      const pagina = new URL(url).searchParams.get('page');
      return { body: { transaction: Array.from({ length: pagina === '1' ? 4000 : 10 }, (_, i) => uno(i)) } };
    });
    const c = await payku.crearCobro({ orden: 'x1', asunto: 'Aclarar dudas', monto: 4_990, email: 'carla@example.com' });
    assert.deepEqual(c.data, { id: 'trx123', url: 'https://des.payku.cl/pagar/trx123', status: 'register' });
    const l = await payku.listarCobros('76543210-K', '2026-11-01', '2026-11-30');
    assert.equal(l.data!.length, 4010);
    assert.equal(llamadas.length, 3);
    assert.equal((llamadas[0].init.headers as Record<string, string>).Authorization, 'Bearer tkpu-prueba');
  });

  test('Payku: una cuenta sin cobros en el rango no es un error', async () => {
    entorno({ USE_MOCKS: '0', PAYKU_TOKEN_PUBLICO: 'tkpu-prueba' });
    simularFetch(() => ({ body: { status: 'failed', message_error: 'there are no records. filter date_init=2026-11-29,date_end=2026-12-06' } }));
    const l = await payku.listarCobros('sandbox', '2026-11-29', '2026-12-06');
    assert.equal(l.ok, true);
    assert.equal(l.respaldo ?? null, null);
    assert.deepEqual(l.data, []);
  });

  test('Fintoc: el error no muestra el link_token, y cae a lo grabado', async () => {
    entorno({ USE_MOCKS: '0', FINTOC_SECRET_KEY: 'sk_test_prueba' });
    const llamadas = simularFetch(() => ({ status: 500, body: { error: { message: 'internal' } } }));
    const r = await fintoc.movimientos({ rut: '76543210-K', linkToken: 'link_SECRETO', cuentaId: 'acc_1', desde: '2025-12-01', hasta: '2026-12-06' });
    assert.equal(r.source, 'mock');
    assert.ok(r.respaldo && !r.respaldo.includes('link_SECRETO'));
    assert.equal((llamadas[0].init.headers as Record<string, string>).Authorization, 'sk_test_prueba');
  });

  test('Fintoc: pagina de a 300', async () => {
    entorno({ USE_MOCKS: '0', FINTOC_SECRET_KEY: 'sk_test_prueba' });
    const m = (i: number) => ({ id: `m${i}`, amount: 1, post_date: '2026-11-05T00:00:00Z', description: 'x', pending: false });
    simularFetch((url) => ({ body: Array.from({ length: new URL(url).searchParams.get('page') === '1' ? 300 : 3 }, (_, i) => m(i)) }));
    const r = await fintoc.movimientos({ rut: '76543210-K', linkToken: 'l', cuentaId: 'a', desde: '2026-11-01', hasta: '2026-11-30' });
    assert.equal(r.source, 'fintoc');
    assert.equal(r.data!.length, 303);
  });

  test('Croma: cuenta los créditos que quedan', async () => {
    entorno({ USE_MOCKS: '0', CROMA_API_KEY: 'croma_test_prueba' });
    const llamadas = simularFetch(() => ({ body: { data: { as_of: '2026-12-05', results: [], count: 0, page: 1, per_page: 20, total: 0, total_is_exact: true, total_pages: 0 } }, headers: { 'x-ratelimit-remaining': '41' } }));
    const r = await croma.buscarSanciones('Nadie Ficticio');
    assert.equal(r.source, 'croma');
    assert.equal(r.data!.creditosRestantes, 41);
    assert.equal(JSON.parse(String(llamadas[0].init.body)).query, 'Nadie Ficticio');
  });

  test('ElevenLabs: el token sale del servidor con xi-api-key', async () => {
    entorno({ USE_MOCKS: '0', ELEVENLABS_API_KEY: 'xi-prueba', ELEVENLABS_AGENT_ID: 'agent_demo' });
    const llamadas = simularFetch(() => ({ body: { token: 'tok-unico' } }));
    const r = await elevenlabs.tokenDeConversacion();
    assert.equal(r.data!.token, 'tok-unico');
    assert.ok(llamadas[0].url.includes('agent_id=agent_demo'));
    assert.equal((llamadas[0].init.headers as Record<string, string>)['xi-api-key'], 'xi-prueba');
  });

  test('un 429 espera lo que pide la API y reintenta una vez', async () => {
    entorno({ USE_MOCKS: '0', CROMA_API_KEY: 'croma_test_prueba' });
    let n = 0;
    simularFetch(() => (++n === 1 ? { status: 429, body: {}, headers: { 'retry-after': '1' } } : { body: { data: { results: [], total: 0 } } }));
    const r = await croma.buscarSanciones('Nadie');
    assert.equal(r.source, 'croma');
    assert.equal(n, 2);
  });

  test('MODO_<FUENTE> manda sobre USE_MOCKS', async () => {
    entorno({ USE_MOCKS: '0', MODO_FAPRO: 'grabado', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x' });
    const llamadas = simularFetch(() => ({ status: 500, body: {} }));
    const r = await fapro.socios('76543210-K');
    assert.equal(r.source, 'mock');
    assert.equal(r.respaldo, undefined);
    assert.equal(llamadas.length, 0);
  });
});

describe('cálculos', () => {
  test('carpeta: detecta un F29 que falta', () => {
    const c = structuredClone(leerGrabado<fapro.CarpetaTributaria>('fapro/76543210-K/carpeta-tributaria')!);
    c.F29 = c.F29.filter((f: any) => !f.REGISTRO.EXTRAS.PERIODO.startsWith('202603'));
    const r = fapro.resumenCarpeta(c, '2026-12-06');
    assert.equal(r.f29MesesDeclarados, 11);
    assert.deepEqual(r.f29PeriodosFaltantes, ['202603 MARZO']);
    // Después del 20, el F29 de noviembre ya venció y falta.
    assert.ok(fapro.resumenCarpeta(leerGrabado('fapro/76543210-K/carpeta-tributaria')!, '2026-12-21').f29PeriodosFaltantes.includes('202611 NOVIEMBRE'));
  });

  test('señales: los anulados no suman', () => {
    const base = { status: 'success', order: 'o', subject: 's' };
    const s = payku.senalesDeCobros([
      { ...base, id: '1', created_at: '2026-11-03 10:00:00', email: 'a@example.com', amount: 100 },
      { ...base, id: '2', created_at: '2026-11-04 10:00:00', email: 'b@example.com', amount: 300 },
      { ...base, id: '3', created_at: '2026-11-05 10:00:00', email: 'b@example.com', amount: 999, nullify: { status: 'complete' } },
    ], '2026-11');
    assert.equal(s.ventasMes[11], 400);
    assert.equal(s.tasaAnulacion, 0.3333);
    assert.equal(s.concentracionTop1, 0.75);
  });

  test('RUT, slug y meses', () => {
    assert.equal(normalizarRut('76.543.210-k'), '76543210-K');
    assert.equal(normalizarRut('76543210k'), '76543210-K');
    assert.equal(slug('INVERSIONES DEL SUR LTDA.'), 'inversiones-del-sur-ltda');
    assert.equal(slug('Carla Muñoz Reyes'), 'carla-munoz-reyes');
    assert.deepEqual(ultimosMeses('2026-02', 3), ['2025-12', '2026-01', '2026-02']);
  });
});

describe('HiGestio: lo que vende el negocio, con permiso del dueño', () => {
  test('modo grabado: el sistema de ventas calza con el SII, y su efectivo con el banco', async () => {
    entorno({ USE_MOCKS: '1' });
    const llamadas = simularFetch(() => ({ status: 500, body: {} }));
    const d = await juntarDatos('76543210-K', { hoy: '2026-12-06', subdominioHigestio: 'PanaderiaLosAromos' });
    assert.equal(llamadas.length, 0);
    assert.equal(d.fuentes.higestio_ventas.source, 'mock');
    // Lo vendido menos lo devuelto es lo declarado: la panadería emite todo desde el sistema. El SII se
    // rearma desde el neto (× 1,19), así que puede correrse un par de pesos por redondeo.
    d.cruce.erp!.forEach((e, i) => assert.ok(Math.abs(e - d.cruce.sii[i]) <= 2, `${d.cruce.meses[i]}: ${e} contra ${d.cruce.sii[i]}`));
    // El efectivo del mostrador es lo que se deposita (más algún vuelto de una devolución).
    d.cruce.efectivoErp!.forEach((e, i) => assert.ok(Math.abs(e - d.cruce.efectivoBanco![i]) <= 15_000, d.cruce.meses[i]));
    assert.equal(Math.round(d.cruce.promedio.efectivoErp! / 100_000) / 10, 2.4);
    assert.ok(d.traza.some((t) => t.name === 'higestio_ventas' && t.kind === 'tool_result'));
  });

  test('sin subdominio no se lee HiGestio y el cruce lo dice con null', async () => {
    entorno({ USE_MOCKS: '1' });
    const d = await juntarDatos('76543210-K', { hoy: '2026-12-06' });
    assert.equal(d.cruce.erp, null);
    assert.equal(d.cruce.promedio.erp, null);
    assert.equal(d.fuentes.higestio_ventas, undefined);
  });

  test('modo real: pide con la llave en el header y en minúsculas', async () => {
    entorno({ USE_MOCKS: '0', HIGESTIO_API_URL: 'https://api.ejemplo.test/api/', HIGESTIO_FINANCIAMIENTO_LLAVE: 'llave-de-prueba' });
    const grabado = (await (async () => {
      entorno({ USE_MOCKS: '1' });
      return higestio.ventasDelNegocio('panaderialosaromos', 12);
    })()).data!;
    entorno({ USE_MOCKS: '0', HIGESTIO_API_URL: 'https://api.ejemplo.test/api/', HIGESTIO_FINANCIAMIENTO_LLAVE: 'llave-de-prueba' });
    const llamadas = simularFetch(() => ({ body: grabado }));
    const r = await higestio.ventasDelNegocio(' PanaderiaLosAromos ', 6);
    assert.equal(r.source, 'higestio');
    assert.equal(llamadas[0].url, 'https://api.ejemplo.test/api/financiamiento/negocios/panaderialosaromos/ventas?meses=6');
    assert.equal((llamadas[0].init.headers as Record<string, string>)['x-llave-de-financiamiento'], 'llave-de-prueba');
  });

  test('modo real: cada negativa de HiGestio se explica en simple', async () => {
    entorno({ USE_MOCKS: '0', HIGESTIO_FINANCIAMIENTO_LLAVE: 'llave-de-prueba' });
    for (const [status, texto] of [[401, 'la llave no es la de financiamiento'], [403, 'no ha dado permiso'], [404, 'no hay un negocio'], [503, 'apagada']] as const) {
      simularFetch(() => ({ status, body: { statusCode: status, code: 'X', message: 'x' } }));
      const r = await higestio.ventasDelNegocio('negociosinpermiso');
      assert.equal(r.ok, false);
      assert.ok(r.error!.includes(texto), r.error);
    }
  });

  test('verificar el código del dueño: POST con la llave; 200 calza, 403 no calza, 429 cerrado, lo demás es error', async () => {
    entorno({ HIGESTIO_API_URL: 'https://api.ejemplo.test/api/', HIGESTIO_FINANCIAMIENTO_LLAVE: 'llave-de-prueba' });
    const negocio = { nombre: 'Almacén de Prueba', rubro: 'almacen', rut: '76111222-8' };
    let llamadas = simularFetch(() => ({ body: { calza: true, subdominio: 'almacen', negocio } }));
    assert.deepEqual(await higestio.verificarCodigo(' Almacen ', 'APTA-7KQ2-X9F4'), { resultado: 'calza', negocio });
    assert.equal(llamadas[0].url, 'https://api.ejemplo.test/api/financiamiento/conexiones/verificar');
    assert.equal(llamadas[0].init.method, 'POST');
    assert.equal((llamadas[0].init.headers as Record<string, string>)['x-llave-de-financiamiento'], 'llave-de-prueba');
    assert.deepEqual(JSON.parse(String(llamadas[0].init.body)), { subdominio: 'almacen', codigo: 'APTA-7KQ2-X9F4' });

    simularFetch(() => ({ status: 403, body: { code: 'CODIGO_DE_CONEXION_NO_CALZA' } }));
    assert.deepEqual(await higestio.verificarCodigo('almacen', 'APTA-2222-3333'), { resultado: 'no_calza' });
    llamadas = simularFetch(() => ({ status: 429, body: { code: 'DEMASIADOS_INTENTOS_DE_CODIGO' }, headers: { 'retry-after': '0' } }));
    assert.deepEqual(await higestio.verificarCodigo('almacen', 'APTA-7KQ2-X9F4'), { resultado: 'bloqueado' });
    simularFetch(() => ({ status: 401, body: { code: 'LLAVE_DE_FINANCIAMIENTO_INVALIDA' } }));
    await assert.rejects(higestio.verificarCodigo('almacen', 'APTA-7KQ2-X9F4'), /la llave no es la de financiamiento/);
    entorno({});
    await assert.rejects(higestio.verificarCodigo('almacen', 'APTA-7KQ2-X9F4'), /faltan HIGESTIO_FINANCIAMIENTO_LLAVE/);
  });

  test('sin la llave usa lo grabado y dice por qué', async () => {
    entorno({ USE_MOCKS: '0' });
    const r = await higestio.ventasDelNegocio('panaderialosaromos');
    assert.equal(r.source, 'mock');
    assert.equal(r.respaldo, 'faltan HIGESTIO_FINANCIAMIENTO_LLAVE');
  });

  test('el cruce con el SII marca la diferencia de cada mes', () => {
    const v = { meses: [
      { mes: '2026-10', total: 1_000_000, devuelto: 0 },
      { mes: '2026-11', total: 600_000, devuelto: 100_000 },
    ] } as unknown as higestio.VentasHiGestio;
    assert.deepEqual(higestio.cruzarConSii(v, [{ mes: '2026-10', bruto: 1_000_000 }, { mes: '2026-11', bruto: 1_000_000 }], ['2026-09', '2026-10', '2026-11']), [
      { mes: '2026-09', erp: 0, sii: 0, diferencia: 0, proporcion: null },
      { mes: '2026-10', erp: 1_000_000, sii: 1_000_000, diferencia: 0, proporcion: 0 },
      { mes: '2026-11', erp: 500_000, sii: 1_000_000, diferencia: -500_000, proporcion: -0.5 },
    ]);
  });
});

describe('riesgo: el expediente para el modelo de Marco', () => {
  const PANADERIA: OpcionesExpediente = {
    hoy: '2026-12-06', razonSocial: 'Panadería Los Aromos SpA', slug: 'panaderia-los-aromos', subdominioHigestio: 'panaderialosaromos',
    declarado: { montoSolicitado: 15_000_000, plazoMeses: 24, destinoFondos: 'inversion', rubro: 'panaderia', ventasMes: 8_000_000 },
  };
  const repoRiesgo = process.env.RIESGO_REPO ?? join(import.meta.dirname, '..', '..', '..');
  const hayModelo = existsSync(join(repoRiesgo, 'modules', 'riesgo', '__init__.py'));

  test('Croma busca el nombre con que la empresa está en el SII, no el que escribió la pyme', async () => {
    entorno({ USE_MOCKS: '1', MODO_FAPRO: 'real', FAPRO_EMAIL: 'demo@example.com', FAPRO_PASSWORD: 'x' });
    simularFetch((url) => url.endsWith('/login') ? { body: LOGIN_OK }
      : url.includes('/api/v2/companies') ? { body: { data: [{ identifier: '76543210-K', business_name: 'PANADERIA LOS AROMOS SPA', connected: 'true' }] } }
      : { body: { status: 'error', message: 'sin datos en la prueba' } });
    const { expediente: x } = await armarExpediente('76.543.210-K', { ...PANADERIA, razonSocial: 'La panadería de Carla' });
    const busquedas = (x.fuentes.CR.crudo as { busquedas: { nombre: string; rol: string }[] }).busquedas;
    assert.deepEqual(busquedas.find((b) => b.rol === 'razon_social')?.nombre, 'PANADERIA LOS AROMOS SPA');
    assert.equal(x.pyme.razon_social, 'PANADERIA LOS AROMOS SPA');
  });

  test('las seis fuentes llegan con la forma que lee normalizar.py', async () => {
    entorno({ USE_MOCKS: '1' });
    const { expediente: x } = await armarExpediente('76.543.210-K', PANADERIA);
    assert.deepEqual(Object.fromEntries(Object.entries(x.fuentes).map(([k, f]) => [k, f.estado])),
      { DEC: 'conectada', KYC: 'conectada', ERP: 'conectada', PK: 'conectada', FA: 'conectada', CR: 'conectada' });
    assert.deepEqual(x.periodo, { desde: '2025-11-01', hasta: '2026-11-30' });
    const fa = x.fuentes.FA.crudo as Record<string, any>;
    assert.ok(fa.resumen_mensual.data.data.length > 0, 'el resumen va con dos niveles de data, como lo entrega Fapro');
    assert.equal(Object.keys(fa).filter((k) => k.startsWith('boletas_')).length, 0, 'sin boletas: el resumen ya las incluye');
    assert.equal(fa.perfil.data.company.start_activities_date, '2020-03-02 00:00:00');
    const roles = (x.fuentes.CR.crudo as any).busquedas.map((b: any) => b.rol);
    assert.deepEqual(roles, ['razon_social', 'representante', 'socio', 'socio', 'socio']);
    assert.equal((x.fuentes.DEC.crudo as any).ventas_declaradas_mes, 8_000_000);
  });

  test('ERP: lo vendido menos lo devuelto es el SII de cada mes, y el efectivo va a la caja', async () => {
    entorno({ USE_MOCKS: '1' });
    const { expediente: x } = await armarExpediente('76.543.210-K', PANADERIA);
    const erp = x.fuentes.ERP.crudo as { documentos: any[]; pagos: any[]; movimientos: any[] };
    const sii = fapro.ventasSii((await fapro.ventasPorMes('76543210-K')).data!, '2026-11', 12);
    for (const { mes, bruto } of sii) {
      const delMes = erp.documentos.filter((d) => d.fecha.startsWith(mes));
      const neto = delMes.reduce((s, d) => s + (d.tipo === 'nota_credito' ? -d.total : d.total), 0);
      assert.ok(Math.abs(neto - bruto) <= 2, `${mes}: ERP ${neto} vs SII ${bruto}`);
    }
    assert.ok(erp.pagos.filter((p) => p.medio === 'efectivo').every((p) => p.cuenta === 'caja'));
    assert.ok(erp.movimientos.some((m) => m.monto < 0), 'los egresos del banco van en negativo');
  });

  test('sin sistema de ventas el ERP queda fallida y dice por qué', async () => {
    entorno({ USE_MOCKS: '1' });
    const { expediente: x } = await armarExpediente('76.543.210-K', { ...PANADERIA, subdominioHigestio: undefined });
    assert.equal(x.fuentes.ERP.estado, 'fallida');
    assert.equal(x.fuentes.ERP.motivo, 'sin_sistema_de_ventas_conectado');
  });

  test('los tres estados de la pantalla en el idioma del modelo', () => {
    assert.deepEqual(riesgo.respuestaDesdeEstado('T1', 'validada', 'boletas', { x: 1 }), { id: 'T1', estado: 'dato_aportado', resumen: 'boletas', datos: { x: 1 } });
    assert.deepEqual(riesgo.respuestaDesdeEstado('T1', 'explicada', 'lo dijo'), { id: 'T1', estado: 'explicada', resumen: 'lo dijo' });
    assert.deepEqual(riesgo.respuestaDesdeEstado('T1', 'abierta', 'no sabe', { x: 1 }), { id: 'T1', estado: 'sin_respuesta', resumen: 'no sabe' });
  });

  test('el modelo califica la panadería y la segunda vuelta cierra sus dudas', { skip: hayModelo ? false : `sin el repo del equipo en ${repoRiesgo}` }, async () => {
    entorno({ USE_MOCKS: '1' });
    const { expediente: x } = await armarExpediente('76.543.210-K', PANADERIA);
    const r = await riesgo.evaluar(x);
    assert.ok(r.ok, r.error);
    const e = r.data!;
    assert.equal(typeof e.calificacion.global, 'number');
    assert.equal(e.disparadores.find((d) => d.id === 'T2')?.activo, false, 'el sistema de ventas calza con el SII');
    const vs = e.variables as { codigo: string; valor: unknown }[];
    assert.equal(vs.find((v) => v.codigo === 'sanciones_socios')?.valor, 1, 'Croma encuentra la sanción del socio');
    const dudas = riesgo.dudasParaElAgente(e);
    assert.ok(dudas.length > 0 && dudas.every((d) => d.pregunta));
    const s = await riesgo.aplicarRespuestas(e, dudas.map((d) => riesgo.respuestaDesdeEstado(d.id, 'explicada', 'respuesta de prueba')), x);
    assert.ok(s.ok, s.error);
    assert.equal(s.data!.estado, 'segunda_calificacion');
  });
});
