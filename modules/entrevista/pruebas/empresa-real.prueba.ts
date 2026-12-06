// Pruebas sin red de una empresa real (apta.higestio.com, Danilo 06-12): el onboarding, conectar HiGestio con
// subdominio y código, conectar el SII con su Clave SII vía Fapro (con términos aceptados), el informe solo con lo conectado y la
// carpeta para el banco, descargada o enviada por Resend. HiGestio, Fapro y Resend van simulados, con una
// empresa inventada (Almacén La Esquina); ningún dato real.
// Correr: npm run probar
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { crearServidor } from '../src/servidor.ts';
import { analisisDe, buscarSesion, olvidarSesiones } from '../src/sesiones.ts';
import { unzipSync, strFromU8 } from 'fflate';
import { olvidarIntentos } from '../src/conexiones.ts';
import { olvidarEnvios } from '../src/carpeta.ts';
import { armarPaquete } from '../src/paquete.ts';
import { cargarFinancistas, cargarGuiaDocumentos, fichaDe } from '../src/financistas.ts';
import { hoyEnChile } from '../src/caso-real.ts';
import { fapro, mesAnterior, ultimosMeses } from '../../senales/src/index.ts';

const VARIABLES = ['USE_MOCKS', 'MODO_FAPRO', 'MODO_PAYKU', 'MODO_FINTOC', 'MODO_CROMA', 'MODO_ELEVENLABS', 'MODO_HIGESTIO', 'MODO_CLAUDE', 'FAPRO_EMAIL', 'FAPRO_PASSWORD',
  'FAPRO_BASE_URL', 'HIGESTIO_API_URL', 'HIGESTIO_FINANCIAMIENTO_LLAVE', 'HIGESTIO_CODIGOS', 'RESEND_API_KEY',
  'CORREO_REMITENTE', 'DEMO_PANADERIA', 'VOZ_CON_DATOS_REALES', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ELEVENLABS_API_KEY', 'ELEVENLABS_AGENT_ID',
  'TOOL_SECRET', 'CASO', 'GRABAR', 'PAYKU_TOKEN_PUBLICO', 'PRECIO_ORIENTACION_CLP', 'PRECIO_DUDAS_CLP', 'CROMA_API_KEY'];

function entorno(vars: Record<string, string> = {}) {
  for (const v of VARIABLES) delete process.env[v];
  Object.assign(process.env, { USE_MOCKS: '1', ...vars });
}

// Todo inventado.
const RUT_EMPRESA = '76.111.222-8';
const RUT_NORMAL = '76111222-8';
const RUT_SIN_FAPRO = '76333444-9';
const SUB = 'almacenlaesquina';
const CODIGO = 'codigo-de-prueba-123';
const LLAVE = 'llave-de-prueba-456';
const CLAVE_SII = 'clave-sii-inventada-321';
const MESES = ultimosMeses(mesAnterior(hoyEnChile()), 12);

const ventasHiGestio = (rut: string | null = RUT_EMPRESA) => ({
  negocio: { nombre: 'Almacén La Esquina', rubro: 'almacen', rut },
  desde: MESES[0],
  hasta: MESES[11],
  meses: MESES.map((mes) => ({ mes, ventas: 900, total: 5_000_000, neto: 4_201_681, devuelto: 0, porDocumento: {}, porMedio: { efectivo: 2_000_000, debito: 3_000_000 }, aCredito: 0, anuladas: { ventas: 0, total: 0 } })),
  promedio: { ventas: 900, total: 5_000_000, neto: 4_201_681, devuelto: 0, aCredito: 0, porMedio: { efectivo: 2_000_000 } },
  concentracionTop1: null,
  generadoEl: new Date().toISOString(),
});

const escHtml = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const respuesta = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

// La red queda bloqueada: solo localhost y lo que se simula aquí.
const fetchOriginal = globalThis.fetch;
const llamadasAfuera: { url: string; init?: RequestInit }[] = [];
let resend: (init?: RequestInit) => Response = () => respuesta(200, { id: 'email_de_prueba' });
let higestioRut: string | null = RUT_EMPRESA;
// El código que el dueño generó en HiGestio (Configuración → Conectar con Apta). HiGestio lo verifica.
const CODIGO_DEL_DUENO = 'APTA-7KQ2-X9F4';
let higestioCerrado = false;
// Si una prueba lo pone, responde por Anthropic (por ejemplo, para que Claude se demore).
let anthropic: ((init?: RequestInit) => Promise<Response>) | null = null;
// Fapro simulado: Almacén La Esquina ya está en la cartera; la otra empresa entra con su Clave SII y queda
// "sincronizando" hasta que la prueba diga que Fapro ya bajó sus datos.
const RUT_SIN_FAPRO_NORMAL = '76333444-9';
const enCartera = new Set<string>();
const vinculadas: { rut: string; password: string; rz?: string }[] = [];
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = new URL(String(url instanceof Request ? url.url : url));
  if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return fetchOriginal(url, init);
  llamadasAfuera.push({ url: u.origin + u.pathname, init });
  const p = u.pathname;
  if (u.hostname === 'api.higestio.com') {
    if (p === '/api/financiamiento/conexiones/verificar' && init?.method === 'POST') {
      const llave = (init?.headers as Record<string, string>)?.['x-llave-de-financiamiento'];
      if (llave !== LLAVE) return respuesta(401, { code: 'LLAVE_DE_FINANCIAMIENTO_INVALIDA' });
      if (higestioCerrado) return new Response(JSON.stringify({ code: 'DEMASIADOS_INTENTOS_DE_CODIGO' }), { status: 429, headers: { 'retry-after': '0' } });
      const b = JSON.parse(String(init?.body ?? '{}'));
      const limpio = (t: string) => String(t).toUpperCase().replace(/[\s-]/g, '');
      if (b.subdominio === SUB && limpio(b.codigo) === limpio(CODIGO_DEL_DUENO)) {
        return respuesta(200, { calza: true, subdominio: SUB, negocio: ventasHiGestio(higestioRut).negocio });
      }
      return respuesta(403, { code: 'CODIGO_DE_CONEXION_NO_CALZA', message: 'Ese código no calza con ese negocio.' });
    }
    if (p === `/api/financiamiento/negocios/${SUB}/ventas`) {
      const llave = (init?.headers as Record<string, string>)?.['x-llave-de-financiamiento'];
      return llave === LLAVE ? respuesta(200, ventasHiGestio(higestioRut)) : respuesta(401, { error: 'llave' });
    }
    return respuesta(404, { error: 'no existe' });
  }
  if (u.hostname === 'api.fapro.app') {
    if (p === '/api/v1.0/login') return respuesta(200, { status: 'success', data: { accessToken: 'tok', token: { expires_at: '2099-01-01T00:00:00Z' } } });
    if (p === '/api/v1.0/company/create_from_password') {
      const b = JSON.parse(String(init?.body ?? '{}'));
      if (b.password !== CLAVE_SII) return respuesta(400, { status: 'error', code: 0, data: [], message: 'la Clave Tributaria ingresada no es correcta', errors: [] });
      vinculadas.push(b);
      return respuesta(200, { status: 'success', code: 1, data: { id: 80, business_name: b.rz ?? b.rut, rut: b.rut }, message: 'Empresa creada correctamente' });
    }
    const est = /^\/api\/v2\/empresas\/([^/]+)\/estado$/.exec(p);
    if (est) return respuesta(200, { status: 'success', data: { conectada: enCartera.has(decodeURIComponent(est[1])) } });
    if (p === '/api/v2/companies') return respuesta(200, { data: [...enCartera].map((r) => ({ identifier: r, business_name: r === RUT_NORMAL ? 'ALMACEN LA ESQUINA SPA' : 'OTRA EMPRESA SPA', connected: '1' })) });
    const rutVentas = u.searchParams.get('rut') ?? '';
    if (p === '/api/v1.0/company/consolidated_summaries_month_closed' && enCartera.has(rutVentas)) {
      return respuesta(200, { status: 'success', data: { data: MESES.map((m) => ({ rut: rutVentas, company_id: '1', operacion: 'VENTA', periodo: m.replace('-', ''), monto_neto: '4000000', monto_exento: '0', total_neto: '4000000' })) } });
    }
    return respuesta(404, { status: 'error', message: 'no encontrado' });
  }
  if (u.hostname === 'api.resend.com' && p === '/emails') return resend(init);
  if (u.hostname === 'api.anthropic.com' && anthropic) return anthropic(init);
  throw new Error(`red bloqueada en las pruebas: ${u.origin}`);
}) as typeof fetch;

let servidor: Server;
let base = '';
before(async () => {
  servidor = crearServidor();
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
after(() => {
  servidor.close();
  globalThis.fetch = fetchOriginal;
});
beforeEach(() => {
  entorno();
  olvidarSesiones();
  olvidarIntentos();
  olvidarEnvios();
  fapro.olvidarSesion();
  llamadasAfuera.length = 0;
  higestioRut = RUT_EMPRESA;
  higestioCerrado = false;
  enCartera.clear();
  enCartera.add(RUT_NORMAL);
  vinculadas.length = 0;
  resend = () => respuesta(200, { id: 'email_de_prueba' });
  anthropic = null;
});
afterEach(() => entorno());

const pedir = async (ruta: string, cuerpo?: unknown, metodo = cuerpo === undefined ? 'GET' : 'POST') => {
  const r = await fetch(`${base}${ruta}`, { method: metodo, ...(cuerpo === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }) });
  const texto = await r.text();
  let body: any = texto;
  try {
    body = JSON.parse(texto);
  } catch {
    /* HTML */
  }
  return { status: r.status, body, headers: r.headers };
};

const DECLARADO = {
  nombre: 'Rosa Pérez', rut: '12.345.678-5', cargo: 'dueña', correo: 'rosa@example.com', empresaRut: RUT_EMPRESA, empresaNombre: 'Almacén La Esquina SpA',
  rubro: 'almacén', region: 'Biobío', desde: '2019', ventasMes: 5_500_000, medios: ['efectivo', 'débito'], registro: 'HiGestio', paraQue: 'comprar mercadería para diciembre',
};
const crearReal = async (extra: Record<string, unknown> = {}) => {
  const r = await pedir('/api/sesion', { monto: 8_000_000, plazoMeses: 24, declarado: { ...DECLARADO, ...extra } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id as string;
};
const conHiGestio = { HIGESTIO_CODIGOS: `otro:abc,${SUB}:${CODIGO}`, HIGESTIO_FINANCIAMIENTO_LLAVE: LLAVE };
const conFapro = { FAPRO_EMAIL: 'apta@example.com', FAPRO_PASSWORD: 'clave-de-prueba' };
let VERSION = '';
const terminos = async () => {
  if (!VERSION) VERSION = (await pedir('/api/terminos/sii')).body.version;
  return { acepta: true, versionTerminos: VERSION };
};

describe('empresa real: onboarding y panadería apagada', () => {
  test('POST /api/sesion con lo declarado valida el RUT y no llama a nadie hasta conectar', async () => {
    const malo = await pedir('/api/sesion', { monto: 8_000_000, plazoMeses: 24, declarado: { ...DECLARADO, empresaRut: '76.111.222-1' } });
    assert.equal(malo.status, 400);
    assert.match(malo.body.error, /RUT de la empresa/);
    const id = await crearReal();
    const v = await pedir(`/api/sesion/${id}`);
    assert.equal(v.status, 200);
    assert.deepEqual(v.body.conexiones, { fapro: false, faproSincronizando: false, higestio: null });
    assert.equal(v.body.empresa, 'Almacén La Esquina SpA');
    assert.equal(v.body.nombre, 'Rosa');
    assert.equal(v.body.pedido.destino, 'capital_de_trabajo', 'mercadería es capital de trabajo');
    assert.deepEqual(v.body.dudas, []);
    assert.equal((await pedir(`/api/sesion/${id}/informe`)).status, 409, 'sin nada conectado no hay informe');
    assert.deepEqual(llamadasAfuera, [], 'nada sale del servidor antes de conectar');
  });

  test('con DEMO_PANADERIA=0 no hay panadería: ni sesión de ejemplo, ni grabada, ni la del dashboard', async () => {
    entorno({ DEMO_PANADERIA: '0' });
    const r = await pedir('/api/sesion', { monto: 8_000_000, plazoMeses: 24 });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /declarado/);
    assert.equal((await pedir('/api/sesion/grabada', {})).status, 404);
    assert.equal((await pedir('/api/sesion/demo')).status, 404);
    const salud = await pedir('/salud');
    assert.equal(salud.body.demo, false);
    assert.equal(salud.body.caso, null);
    assert.equal((await pedir('/api/sesion', { monto: 8_000_000, plazoMeses: 24, declarado: DECLARADO })).status, 201, 'una empresa real sí entra');
  });
});

describe('empresa real: conectar HiGestio y Fapro', () => {
  test('HiGestio: sin códigos en el servidor no se conecta; con el código que no calza, 403; con el que calza, sus ventas', async () => {
    const id = await crearReal();
    assert.equal((await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO })).status, 503);
    entorno(conHiGestio);
    const mal = await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: 'otro-codigo' });
    assert.equal(mal.status, 403);
    assert.match(mal.body.error, /código no calza/);
    assert.deepEqual(llamadasAfuera.map((x) => x.url), ['https://api.higestio.com/api/financiamiento/conexiones/verificar'], 'con un código malo HiGestio lo verifica, pero no se leen las ventas');
    llamadasAfuera.length = 0;
    const ok = await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: `${SUB}.higestio.com`, codigo: CODIGO });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual({ ...ok.body, desde: undefined, hasta: undefined }, { ok: true, negocio: 'Almacén La Esquina', meses: 12, ventasMes: 5_000_000, desde: undefined, hasta: undefined });
    assert.ok(!llamadasAfuera.some((x) => x.url.endsWith('/verificar')), 'el código del entorno no se le pregunta a HiGestio');
    const enviada = llamadasAfuera.find((x) => x.url.includes('/financiamiento/'));
    assert.equal((enviada?.init?.headers as Record<string, string>)['x-llave-de-financiamiento'], LLAVE, 'la llave va a HiGestio');
    const v = await pedir(`/api/sesion/${id}`);
    assert.deepEqual(v.body.conexiones.higestio, { subdominio: SUB, negocio: 'Almacén La Esquina' });
    assert.ok(!JSON.stringify(v.body).includes(LLAVE) && !JSON.stringify(v.body).includes(CODIGO), 'ni la llave ni el código vuelven a la pantalla');
  });

  test('HiGestio: el código que generó el dueño en HiGestio lo verifica HiGestio, sin tocar HIGESTIO_CODIGOS', async () => {
    // HIGESTIO_CODIGOS no trae este negocio (o viene vacía): manda HiGestio.
    entorno({ HIGESTIO_FINANCIAMIENTO_LLAVE: LLAVE, HIGESTIO_CODIGOS: 'otro:abc' });
    const id = await crearReal();
    const mal = await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: 'APTA-2222-3333' });
    assert.equal(mal.status, 403);
    assert.match(mal.body.error, /código no calza/);
    assert.match(mal.body.error, /Conectar con Apta/, 'le dice dónde se genera');
    assert.deepEqual(llamadasAfuera.map((x) => x.url), ['https://api.higestio.com/api/financiamiento/conexiones/verificar'], 'con un código malo no se leen las ventas');
    assert.equal((llamadasAfuera[0].init?.headers as Record<string, string>)['x-llave-de-financiamiento'], LLAVE, 'la llave va a HiGestio');

    llamadasAfuera.length = 0;
    // Como lo dicta el dueño: en minúsculas y con espacios.
    const ok = await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: ' apta 7kq2 x9f4 ' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.negocio, 'Almacén La Esquina');
    assert.equal(ok.body.meses, 12);
    assert.deepEqual(llamadasAfuera.map((x) => x.url.replace('https://api.higestio.com/api', '')), ['/financiamiento/conexiones/verificar', `/financiamiento/negocios/${SUB}/ventas`]);
    const v = await pedir(`/api/sesion/${id}`);
    assert.deepEqual(v.body.conexiones.higestio, { subdominio: SUB, negocio: 'Almacén La Esquina' });
    assert.ok(!JSON.stringify(v.body).includes('7KQ2') && !JSON.stringify(v.body).includes('7kq2'), 'el código no vuelve a la pantalla');
  });

  test('HiGestio: un negocio que sigue en HIGESTIO_CODIGOS también entra con el código que el dueño generó en HiGestio', async () => {
    // Don Claudio, 06-12: está en HIGESTIO_CODIGOS y generó su código en HiGestio; Apta lo rechazaba sin preguntar.
    entorno(conHiGestio);
    const id = await crearReal();
    const ok = await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO_DEL_DUENO });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.negocio, 'Almacén La Esquina');
    assert.deepEqual(llamadasAfuera.map((x) => x.url.replace('https://api.higestio.com/api', '')), ['/financiamiento/conexiones/verificar', `/financiamiento/negocios/${SUB}/ventas`]);
  });

  test('HiGestio: si HiGestio cerró el negocio por códigos malos, 429; sin la llave, 503 sin llamar a nadie', async () => {
    entorno({ HIGESTIO_FINANCIAMIENTO_LLAVE: LLAVE });
    const id = await crearReal();
    higestioCerrado = true;
    const r = await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO_DEL_DUENO });
    assert.equal(r.status, 429);
    assert.match(r.body.error, /Espera unos minutos/);
    entorno();
    llamadasAfuera.length = 0;
    assert.equal((await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO_DEL_DUENO })).status, 503);
    assert.equal(llamadasAfuera.length, 0);
  });

  test('HiGestio: los 8 fallos de Apta también cuentan cuando verifica HiGestio', async () => {
    entorno({ HIGESTIO_FINANCIAMIENTO_LLAVE: LLAVE });
    const id = await crearReal();
    for (let i = 0; i < 8; i++) assert.equal((await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: `APTA-2222-333${i + 2}` })).status, 403);
    llamadasAfuera.length = 0;
    assert.equal((await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO_DEL_DUENO })).status, 429);
    assert.equal(llamadasAfuera.length, 0, 'bloqueado, ni pregunta');
  });

  test('HiGestio: después de 8 códigos malos se bloquea un rato; la sesión de ejemplo no se conecta', async () => {
    entorno(conHiGestio);
    const id = await crearReal();
    for (let i = 0; i < 8; i++) assert.equal((await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: `malo-${i}` })).status, 403);
    assert.equal((await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO })).status, 429);
    const demo = await pedir('/api/sesion', {});
    assert.equal((await pedir(`/api/sesion/${demo.body.id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO })).status, 409);
  });

  test('Fapro: sin términos no sale nada; la clave mala da 403 y no queda en ninguna parte; la buena sincroniza y conecta', async () => {
    entorno(conFapro);
    const t = await pedir('/api/terminos/sii');
    assert.equal(t.status, 200);
    assert.ok(t.body.version && t.body.puntos.length >= 4, 'los términos salen del back, con versión');
    const id = await crearReal({ empresaRut: RUT_SIN_FAPRO });

    const sinTerminos = await pedir(`/api/sesion/${id}/conexion/fapro`, { clave: CLAVE_SII });
    assert.equal(sinTerminos.status, 400);
    assert.equal(sinTerminos.body.pideTerminos, true);
    assert.equal(sinTerminos.body.versionTerminos, t.body.version);
    const viejos = await pedir(`/api/sesion/${id}/conexion/fapro`, { clave: CLAVE_SII, acepta: true, versionTerminos: 'otra' });
    assert.equal(viejos.status, 400, 'términos de otra versión no sirven');
    assert.equal(llamadasAfuera.length, 0, 'sin términos aceptados la clave no sale del servidor');

    const mala = await pedir(`/api/sesion/${id}/conexion/fapro`, { clave: 'mala-clave-999', ...(await terminos()) });
    assert.equal(mala.status, 403);
    assert.match(mala.body.error, /no es correcta/);

    const buena = await pedir(`/api/sesion/${id}/conexion/fapro`, { clave: CLAVE_SII, ...(await terminos()) });
    assert.equal(buena.status, 202, JSON.stringify(buena.body));
    assert.deepEqual(buena.body, { conectada: false, sincronizando: true, versionTerminos: VERSION });
    assert.deepEqual(vinculadas, [{ rut: RUT_SIN_FAPRO_NORMAL, password: CLAVE_SII, rz: 'Almacén La Esquina SpA' }], 'la clave va a Fapro con el RUT y la razón social');
    const enviada = llamadasAfuera.find((x) => x.url.endsWith('/create_from_password'));
    assert.equal((enviada?.init?.headers as Record<string, string>).Authorization, 'Bearer tok', 'con el token de Apta, desde el servidor');

    assert.equal((await pedir(`/api/sesion/${id}/conexion/fapro`)).body.sincronizando, true, 'mientras Fapro baja los datos');
    assert.equal((await pedir(`/api/sesion/${id}`)).body.conexiones.faproSincronizando, true);
    assert.equal((await pedir(`/api/sesion/${id}/informe`)).status, 409, 'sincronizando todavía no hay informe');

    enCartera.add(RUT_SIN_FAPRO_NORMAL);
    const lista = await pedir(`/api/sesion/${id}/conexion/fapro`);
    assert.equal(lista.status, 200);
    assert.deepEqual(lista.body, { conectada: true, sincronizando: false, empresa: 'OTRA EMPRESA SPA', meses: 12, ventasMes: 4_760_000 });
    const v = await pedir(`/api/sesion/${id}`);
    assert.equal(v.body.conexiones.fapro, true);
    assert.equal(v.body.conexiones.faproSincronizando, false);
    const todo = JSON.stringify(v.body) + JSON.stringify((await pedir(`/api/sesion/${id}/informe`)).body);
    assert.ok(!todo.includes(CLAVE_SII) && !todo.includes('mala-clave-999'), 'ninguna clave queda en la sesión, el trace ni el informe');
    assert.ok(todo.includes('terminos_sii'), 'el trace anota qué términos aceptó');
  });

  test('Fapro: si ya está en la cartera conecta al tiro; sin clave solo con HiGestio del mismo RUT; 3 claves malas bloquean', async () => {
    entorno({ ...conFapro, ...conHiGestio });
    const conClave = await pedir(`/api/sesion/${await crearReal()}/conexion/fapro`, { clave: CLAVE_SII, ...(await terminos()) });
    assert.equal(conClave.status, 200, JSON.stringify(conClave.body));
    assert.deepEqual(conClave.body, { conectada: true, sincronizando: false, empresa: 'ALMACEN LA ESQUINA SPA', meses: 12, ventasMes: 4_760_000 });

    const id = await crearReal();
    const sinClave = await pedir(`/api/sesion/${id}/conexion/fapro`, await terminos());
    assert.equal(sinClave.status, 400, 'saber el RUT no basta');
    assert.equal(sinClave.body.pideClave, true);
    for (let i = 0; i < 3; i++) assert.equal((await pedir(`/api/sesion/${id}/conexion/fapro`, { clave: `mala-${i}`, ...(await terminos()) })).status, 403);
    assert.equal((await pedir(`/api/sesion/${id}/conexion/fapro`, { clave: CLAVE_SII, ...(await terminos()) })).status, 429, 'para que el SII no bloquee la clave');

    const conNegocio = await crearReal();
    assert.equal((await pedir(`/api/sesion/${conNegocio}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO })).status, 200);
    const f = await pedir(`/api/sesion/${conNegocio}/conexion/fapro`, await terminos());
    assert.equal(f.status, 200, 'HiGestio con el mismo RUT ya probó que es suya');
    assert.equal(f.body.conectada, true);
  });
});

describe('empresa real: informe, voz y carpeta', () => {
  // HiGestio con el mismo RUT prueba que la empresa es suya: Fapro se conecta sin otro código.
  const conectarTodo = async () => {
    const id = await crearReal();
    assert.equal((await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO })).status, 200);
    const f = await pedir(`/api/sesion/${id}/conexion/fapro`, await terminos());
    assert.equal(f.status, 200, JSON.stringify(f.body));
    return id;
  };

  test('el informe sale solo de lo conectado: sin Payku ni banco de ejemplo; sin MODO_CLAUDE=real, nada va a Anthropic', async () => {
    entorno({ ...conHiGestio, ...conFapro, MODO_CLAUDE: 'grabado', ANTHROPIC_API_KEY: 'sk-ant-de-prueba' });
    const id = await conectarTodo();
    const inf = await pedir(`/api/sesion/${id}/informe`);
    assert.equal(inf.status, 200, JSON.stringify(inf.body).slice(0, 300));
    const series = inf.body.ventas.series.map((x: any) => x.fuente);
    assert.deepEqual(series.sort(), ['SII vía Fapro', 'Sistema de ventas (ERP)']);
    assert.ok(inf.body.fuentes.every((x: any) => x.source !== 'mock'), `nada grabado: ${JSON.stringify(inf.body.fuentes)}`);
    assert.equal(inf.body.ventas.series.find((x: any) => x.fuente === 'Sistema de ventas (ERP)').promedio, 5_000_000);
    assert.ok(!llamadasAfuera.some((x) => x.url.includes('anthropic')), 'nada a Anthropic');
    assert.ok(!llamadasAfuera.some((x) => /payku|fintoc/.test(x.url)), 'ni Payku ni Fintoc');
    if (inf.body.calificacion) assert.notEqual(inf.body.calificacion.guion, 'claude');
  });

  test('con MODO_CLAUDE=real, Claude toma los datos de la empresa real (Danilo, 06-12)', async () => {
    // "los datos los tiene que tomar el modelo y lo tiene que tomar claude como ya habiamos acordado".
    entorno({ ...conHiGestio, ...conFapro, MODO_CLAUDE: 'real', ANTHROPIC_API_KEY: 'sk-ant-de-prueba' });
    const id = await conectarTodo();
    const inf = await pedir(`/api/sesion/${id}/informe`);
    assert.equal(inf.status, 200, JSON.stringify(inf.body).slice(0, 300));
    assert.ok(llamadasAfuera.some((x) => x.url.includes('anthropic')), 'el analista le pide el guion a Claude');
    assert.ok(!llamadasAfuera.some((x) => /payku|fintoc/.test(x.url)), 'ni Payku ni Fintoc');
  });

  test('la nota sale sin esperar a Claude, y a Fapro se le pide cada dato una vez (Danilo, 06-12)', async () => {
    // "el algoritmo puede demorarse menos": el modelo de riesgo tarda 0,15 s. Lo lento era pedirle todo dos veces a
    // Fapro (juntar los datos y el expediente del analista) y esperar a que Claude escribiera el guion (30 s a 2 min).
    entorno({ ...conHiGestio, ...conFapro, MODO_CLAUDE: 'real', ANTHROPIC_API_KEY: 'sk-ant-de-prueba' });
    let llegoAClaude: () => void = () => {};
    const llego = new Promise<void>((ok) => {
      llegoAClaude = ok;
    });
    let soltarClaude: () => void = () => {};
    anthropic = () => {
      llegoAClaude();
      return new Promise((ok) => {
        soltarClaude = () => ok(respuesta(400, { type: 'error', error: { type: 'invalid_request_error', message: 'de prueba' } }));
      });
    };
    const id = await conectarTodo();
    let reloj: ReturnType<typeof setTimeout> | undefined;
    const inf = await Promise.race([
      pedir(`/api/sesion/${id}/informe`),
      new Promise<never>((_, no) => {
        // Si el informe espera a Claude, se suelta a Claude para que la prueba falle en vez de quedar colgada.
        reloj = setTimeout(() => {
          soltarClaude();
          no(new Error('el informe se quedó esperando a Claude'));
        }, 5_000);
      }),
    ]).finally(() => clearTimeout(reloj));
    assert.equal(inf.status, 200, JSON.stringify(inf.body).slice(0, 300));
    assert.equal(inf.body.calificacion.guion, 'plantilla', 'mientras Claude escribe, el texto es de la plantilla');
    assert.ok(inf.body.calificacion.analisis.length > 0);
    assert.equal(llamadasAfuera.filter((x) => x.url.includes('consolidated_summaries_month_closed')).length, 1, 'a Fapro se le pidió una vez');

    const s = buscarSesion(id)!;
    const dudas = s.dudas.length;
    await llego;
    soltarClaude();
    const fin = await analisisDe(s);
    assert.ok(fin!.analisis.redaccion!.avisos.some((x) => x.startsWith('Claude:')), 'el resultado completo llega cuando Claude termina');
    assert.equal(s.analisis, fin);
    assert.equal(s.dudas.length, dudas, 'las dudas son las mismas: solo cambia cómo se dicen');
  });

  test('la voz queda apagada para una empresa real hasta que Danilo la prenda', async () => {
    entorno({ ...conHiGestio, MODO_ELEVENLABS: 'real', ELEVENLABS_API_KEY: 'sk_prueba', ELEVENLABS_AGENT_ID: 'agent_prueba' });
    const id = await crearReal();
    const t = await pedir(`/api/token?sesion=${id}`);
    assert.equal(t.status, 200);
    assert.equal(t.body.vozApagada, true);
    assert.equal(t.body.token, null);
    assert.ok(!llamadasAfuera.some((x) => x.url.includes('elevenlabs')), 'ni siquiera se pide el token');
  });

  test('la orientación pagada dice qué documento conseguir, no repite la revisión gratis (Danilo, 06-12)', async () => {
    // "el sistema muestra la misma pantalla de la consulta gratuita con el agente al pagar el payku directo".
    entorno({ ...conHiGestio, ...conFapro });
    const id = await conectarTodo();
    assert.equal((await pedir(`/api/sesion/${id}/orientacion`)).body.contenido, null, 'sin pagar no trae nada');
    await pedir(`/api/sesion/${id}/informe`);
    const s = buscarSesion(id)!;
    // Una fuente que la pyme no conectó (T12) no es un documento que le falte. Y una de ventas sí lo es.
    s.dudas.push(
      { id: 'T12-PK', tema: 'modelo', titulo: 'Fuente no conectada', queNoCalza: 'PK: fallida (no está conectada)', estado: 'abierta', conQue: null, loQueDijo: null, actualizada: null },
      { id: 'R-VENTAS-PRUEBA', tema: 'ventas', titulo: 'Lo que declara no calza con el SII', queNoCalza: 'Declaró 5,5 millones y el SII dice 4,0.', estado: 'abierta', conQue: null, loQueDijo: null, actualizada: null },
    );
    assert.equal((await pedir(`/api/sesion/${id}/orientacion`, {})).body.pagado, true);
    const c = (await pedir(`/api/sesion/${id}/orientacion`)).body.contenido;
    assert.ok(Array.isArray(c.porConseguir) && typeof c.soloConversando === 'number', JSON.stringify(c).slice(0, 300));
    const ventas = c.porConseguir.find((x: any) => x.duda === 'Lo que declara no calza con el SII');
    assert.ok(ventas, 'la duda de ventas trae su documento');
    assert.match(ventas.titulo, /cartola|libro de ventas/i);
    assert.ok(!JSON.stringify(c.porConseguir).includes('Fuente no conectada'), 'sin las fuentes no conectadas');
    assert.ok(!JSON.stringify(c.porConseguir).includes('Cierra la duda'), 'sin la frase interna');
    const abiertas = s.dudas.filter((x) => x.estado === 'abierta' && !x.id.startsWith('T12'));
    assert.ok(c.porConseguir.length + c.soloConversando <= abiertas.length);
    assert.ok(c.porConseguir.length + c.soloConversando >= 1);
  });

  test('la carpeta: solo con la orientación pagada; se descarga en un zip con todos los datos y se manda por Resend sin fingir', async () => {
    entorno({ ...conHiGestio, ...conFapro });
    const id = await conectarTodo();
    assert.equal((await pedir(`/api/sesion/${id}/carpeta?financista=bancoestado-fogape`)).status, 402);
    assert.equal((await pedir(`/api/sesion/${id}/carpeta?financista=no-existe`)).status, 404);
    assert.equal((await pedir(`/api/sesion/${id}/orientacion`, {})).body.pagado, true, 'Payku de prueba: se aprueba solo');

    const c = await pedir(`/api/sesion/${id}/carpeta?financista=bancoestado-credito-comercio-micro`);
    assert.equal(c.status, 200);
    assert.match(c.headers.get('content-type') ?? '', /text\/html/);
    for (const t of ['Carpeta para', 'Requisitos de', 'Documentos y cómo conseguirlos', 'Sistema de ventas (ERP)', 'Almacén La Esquina SpA']) assert.ok(c.body.includes(t), t);
    // La guía de documentos la mantiene otra sesión: lo esperado sale de los mismos datos, no de un texto fijo.
    const f = cargarFinancistas().find((x) => x.id === 'bancoestado-credito-comercio-micro')!;
    const docs = fichaDe(f, cargarGuiaDocumentos()).documentos ?? [];
    for (const doc of docs) {
      assert.ok(c.body.includes(escHtml(doc.nombre)), doc.nombre);
      if (doc.como) assert.ok(c.body.includes(`Lo emite: ${escHtml(doc.como.quien_lo_emite)}`), `quién emite ${doc.nombre}`);
    }
    assert.ok(!c.body.includes('<script'), 'sin scripts');

    // Un documento que subió la empresa: tiene que ir en el zip, tal cual.
    const sesion = buscarSesion(id)!;
    const cotizacion = Buffer.from('%PDF-1.4 cotización de prueba');
    sesion.pendientes.push({
      id: 'p_cotizacion', duda: null, tipo: 'cotizacion', titulo: 'Cotización de la vitrina', paraQue: 'saber en qué se usa la plata', obligatorio: false,
      pedidoPor: 'agente', estado: 'revisado', creado: new Date().toISOString(), actualizado: new Date().toISOString(),
      documento: { nombre: 'Cotización Vitrina.PDF', tipoMime: 'application/pdf', bytes: cotizacion.length, sha256: 'x', subido: new Date().toISOString() },
      analisis: null,
    } as any);
    sesion.archivos.set('p_cotizacion', cotizacion);
    // Una duda del modelo que solo dice que una fuente no se conectó (T12): habla de la conexión, no de la empresa.
    sesion.dudas.push({ id: 'T12-PK', tema: 'modelo', titulo: 'Fuente no conectada', queNoCalza: 'PK: fallida (no está conectada)', estado: 'abierta', conQue: null, loQueDijo: null, actualizada: null });

    // La descarga: un zip con el informe en PDF, la planilla con todos los datos y los documentos. No el HTML.
    const d = await fetch(`${base}/api/sesion/${id}/carpeta?financista=bancoestado-credito-comercio-micro&descargar=1`);
    assert.equal(d.status, 200);
    assert.equal(d.headers.get('content-type'), 'application/zip');
    assert.match(d.headers.get('content-disposition') ?? '', /attachment; filename="almacen-la-esquina-spa-bancoestado-credito-comercio-micro\.zip"/);
    const zip = unzipSync(new Uint8Array(await d.arrayBuffer()));
    assert.deepEqual(Object.keys(zip).sort(), ['datos.xlsx', 'documentos/1-cotizacion-de-la-vitrina.pdf', 'informe.pdf']);
    assert.equal(strFromU8(zip['informe.pdf'].slice(0, 5)), '%PDF-');
    assert.deepEqual(Buffer.from(zip['documentos/1-cotizacion-de-la-vitrina.pdf']), cotizacion, 'el documento va tal cual');
    const xlsx = unzipSync(zip['datos.xlsx']);
    const libro = strFromU8(xlsx['xl/workbook.xml']);
    for (const hoja of ['Contribuyente', 'Solicitud', 'Ventas mensuales', 'Registro compras y ventas', 'Sistema de ventas', 'Documentos', 'Fuentes']) assert.ok(libro.includes(`name="${hoja}"`), `hoja ${hoja}`);
    // Fapro simulado no entrega carpeta tributaria ni deuda: la hoja no se inventa vacía.
    assert.ok(!libro.includes('name="Situación tributaria"'));
    // Los datos mismos, no dónde conseguirlos: el total de HiGestio de cada mes y lo que declaró al SII.
    const todo = Object.entries(xlsx).filter(([k]) => k.startsWith('xl/')).map(([, v]) => strFromU8(v)).join('\n');
    assert.ok(todo.includes('<v>5000000</v>'), 'el total de HiGestio de cada mes');
    assert.ok(todo.includes('<v>4000000</v>'), 'las ventas netas declaradas al SII');
    assert.ok(!todo.includes('cómo conseguir') && !todo.includes('Lo emite'), 'sin la guía de dónde conseguirlos');
    assert.ok(todo.includes('Sistema de ventas (HiGestio)') && !todo.includes('higestio_ventas'), 'las fuentes con su nombre, no el interno');
    assert.ok(!todo.includes('Fuente no conectada'), 'sin las dudas de conexión del modelo');
    // Formato de documento formal: el PDF y la planilla llevan el mismo folio y el mismo código de control.
    const pdf = await armarPaquete(sesion, f);
    assert.match(pdf.emision.folio, /^\d{8}-[0-9A-F]{6}$/);
    assert.match(pdf.emision.control, /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/);
    assert.equal(pdf.emision.rut, '76.111.222-8');
    assert.ok(todo.includes(pdf.emision.control), 'el código de control también en la planilla');
    assert.ok(todo.includes('INFORME DE ANTECEDENTES FINANCIEROS'));
    assert.equal(pdf.emision.demostracion, false, 'la empresa real trae solo datos reales');
    // Payku y el banco están apagados para una empresa real: no se consultan, así que no aparecen como si fallaran.
    assert.ok(!todo.includes('Payku</') && !todo.includes('vía Fintoc'), 'sin las fuentes que no se consultan');
    assert.ok(!todo.includes('DEMOSTRACIÓN'));
    // La sesión de ejemplo usa respuestas grabadas: su carpeta lo dice en grande, no se hace pasar por real.
    const demo = await pedir('/api/sesion', {});
    const ejemplo = await armarPaquete(buscarSesion(demo.body.id)!, f);
    assert.equal(ejemplo.emision.demostracion, true);
    const libroEjemplo = Object.entries(unzipSync(ejemplo.xlsx)).filter(([k]) => k.startsWith('xl/')).map(([, v]) => strFromU8(v)).join('\n');
    assert.ok(libroEjemplo.includes('DATOS DE DEMOSTRACIÓN'));
    assert.ok(libroEjemplo.includes('Grabado (demostración)'));

    const sinCorreo = await pedir(`/api/sesion/${id}/carpeta/enviar`, { financista: 'bancoestado-credito-comercio-micro', correo: 'ejecutivo@example.com' });
    assert.equal(sinCorreo.status, 503, 'sin Resend configurado no se finge que salió');
    entorno({ ...conHiGestio, ...conFapro, RESEND_API_KEY: 're_de_prueba', CORREO_REMITENTE: 'Apta <apta@example.com>' });
    assert.equal((await pedir(`/api/sesion/${id}/carpeta/enviar`, { financista: 'bancoestado-credito-comercio-micro', correo: 'no-es-correo' })).status, 400);
    let enviado: any = null;
    let auth = '';
    resend = (init) => {
      enviado = JSON.parse(String(init?.body));
      auth = (init?.headers as Record<string, string>).Authorization;
      return respuesta(200, { id: 'email_123' });
    };
    const ok = await pedir(`/api/sesion/${id}/carpeta/enviar`, { financista: 'bancoestado-credito-comercio-micro', correo: 'ejecutivo@example.com' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual(ok.body, { enviado: true, a: 'ejecutivo@example.com', id: 'email_123' });
    assert.equal(auth, 'Bearer re_de_prueba');
    assert.deepEqual(enviado.to, ['ejecutivo@example.com']);
    assert.equal(enviado.from, 'Apta <apta@example.com>');
    assert.equal(enviado.reply_to, 'rosa@example.com', 'el banco le responde a la empresa');
    // El informe en PDF suelto, para abrirlo en el celular, y el zip con todo.
    assert.deepEqual(enviado.attachments.map((a: any) => a.filename), ['informe.pdf', 'almacen-la-esquina-spa-bancoestado-credito-comercio-micro.zip']);
    assert.equal(Buffer.from(enviado.attachments[0].content, 'base64').subarray(0, 5).toString(), '%PDF-');
    const adjunto = unzipSync(new Uint8Array(Buffer.from(enviado.attachments[1].content, 'base64')));
    assert.ok(adjunto['datos.xlsx'] && adjunto['informe.pdf'] && adjunto['documentos/1-cotizacion-de-la-vitrina.pdf'], 'el zip del correo trae todo');
    assert.match(enviado.html, /datos\.xlsx/);
    assert.match(enviado.html, /y el documento que subiste/);

    // A su propio correo: la respuesta no se manda a sí misma.
    const propio = await pedir(`/api/sesion/${id}/carpeta/enviar`, { financista: 'bancoestado-credito-comercio-micro', correo: 'rosa@example.com' });
    assert.equal(propio.status, 200);
    assert.equal(enviado.reply_to, undefined);
    assert.ok(!JSON.stringify(ok.body).includes('re_de_prueba'), 'la key no vuelve');

    resend = () => respuesta(422, { message: 'dominio sin verificar' });
    const falla = await pedir(`/api/sesion/${id}/carpeta/enviar`, { financista: 'bancoestado-credito-comercio-micro', correo: 'ejecutivo@example.com' });
    assert.equal(falla.status, 502);
    assert.match(falla.body.error, /Resend respondió 422 \(dominio sin verificar\)/);
  });
});
