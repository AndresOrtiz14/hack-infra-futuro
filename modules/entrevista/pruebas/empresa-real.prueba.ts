// Pruebas sin red de una empresa real (apta.higestio.com, Danilo 06-12): el onboarding, conectar HiGestio con
// subdominio y código, conectar Fapro (o su página de enrolamiento), el informe solo con lo conectado y la
// carpeta para el banco, descargada o enviada por Resend. HiGestio, Fapro y Resend van simulados, con una
// empresa inventada (Almacén La Esquina); ningún dato real.
// Correr: npm run probar
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { crearServidor } from '../src/servidor.ts';
import { olvidarSesiones } from '../src/sesiones.ts';
import { olvidarIntentos } from '../src/conexiones.ts';
import { olvidarEnvios } from '../src/carpeta.ts';
import { hoyEnChile } from '../src/caso-real.ts';
import { fapro, mesAnterior, ultimosMeses } from '../../senales/src/index.ts';

const VARIABLES = ['USE_MOCKS', 'MODO_FAPRO', 'MODO_PAYKU', 'MODO_FINTOC', 'MODO_CROMA', 'MODO_ELEVENLABS', 'MODO_HIGESTIO', 'MODO_CLAUDE', 'FAPRO_EMAIL', 'FAPRO_PASSWORD',
  'FAPRO_BASE_URL', 'FAPRO_ENROLAMIENTO_URL', 'FAPRO_CODIGOS', 'HIGESTIO_API_URL', 'HIGESTIO_FINANCIAMIENTO_LLAVE', 'HIGESTIO_CODIGOS', 'RESEND_API_KEY',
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

const respuesta = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

// La red queda bloqueada: solo localhost y lo que se simula aquí.
const fetchOriginal = globalThis.fetch;
const llamadasAfuera: { url: string; init?: RequestInit }[] = [];
let resend: (init?: RequestInit) => Response = () => respuesta(200, { id: 'email_de_prueba' });
let higestioRut: string | null = RUT_EMPRESA;
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = new URL(String(url instanceof Request ? url.url : url));
  if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return fetchOriginal(url, init);
  llamadasAfuera.push({ url: u.origin + u.pathname, init });
  const p = u.pathname;
  if (u.hostname === 'api.higestio.com') {
    if (p === `/api/financiamiento/negocios/${SUB}/ventas`) {
      const llave = (init?.headers as Record<string, string>)?.['x-llave-de-financiamiento'];
      return llave === LLAVE ? respuesta(200, ventasHiGestio(higestioRut)) : respuesta(401, { error: 'llave' });
    }
    return respuesta(404, { error: 'no existe' });
  }
  if (u.hostname === 'api.fapro.app') {
    if (p === '/api/v1.0/login') return respuesta(200, { status: 'success', data: { accessToken: 'tok', token: { expires_at: '2099-01-01T00:00:00Z' } } });
    if (p === `/api/v2/empresas/${RUT_NORMAL}/estado`) return respuesta(200, { status: 'success', data: { conectada: true } });
    if (p === '/api/v2/companies') return respuesta(200, { data: [{ identifier: RUT_NORMAL, business_name: 'ALMACEN LA ESQUINA SPA', connected: '1' }] });
    if (p === '/api/v1.0/company/consolidated_summaries_month_closed' && u.searchParams.get('rut') === RUT_NORMAL) {
      return respuesta(200, { status: 'success', data: { data: MESES.map((m) => ({ rut: RUT_NORMAL, company_id: '1', operacion: 'VENTA', periodo: m.replace('-', ''), monto_neto: '4000000', monto_exento: '0', total_neto: '4000000' })) } });
    }
    return respuesta(404, { status: 'error', message: 'no encontrado' });
  }
  if (u.hostname === 'api.resend.com' && p === '/emails') return resend(init);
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
  resend = () => respuesta(200, { id: 'email_de_prueba' });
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
const conFapro = { FAPRO_EMAIL: 'apta@example.com', FAPRO_PASSWORD: 'clave-de-prueba', FAPRO_ENROLAMIENTO_URL: 'https://enrolamiento.example/apta' };

describe('empresa real: onboarding y panadería apagada', () => {
  test('POST /api/sesion con lo declarado valida el RUT y no llama a nadie hasta conectar', async () => {
    const malo = await pedir('/api/sesion', { monto: 8_000_000, plazoMeses: 24, declarado: { ...DECLARADO, empresaRut: '76.111.222-1' } });
    assert.equal(malo.status, 400);
    assert.match(malo.body.error, /RUT de la empresa/);
    const id = await crearReal();
    const v = await pedir(`/api/sesion/${id}`);
    assert.equal(v.status, 200);
    assert.deepEqual(v.body.conexiones, { fapro: false, higestio: null });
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
    assert.equal(llamadasAfuera.length, 0, 'con un código malo no se llama a HiGestio');
    const ok = await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: `${SUB}.higestio.com`, codigo: CODIGO });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual({ ...ok.body, desde: undefined, hasta: undefined }, { ok: true, negocio: 'Almacén La Esquina', meses: 12, ventasMes: 5_000_000, desde: undefined, hasta: undefined });
    const enviada = llamadasAfuera.find((x) => x.url.includes('/financiamiento/'));
    assert.equal((enviada?.init?.headers as Record<string, string>)['x-llave-de-financiamiento'], LLAVE, 'la llave va a HiGestio');
    const v = await pedir(`/api/sesion/${id}`);
    assert.deepEqual(v.body.conexiones.higestio, { subdominio: SUB, negocio: 'Almacén La Esquina' });
    assert.ok(!JSON.stringify(v.body).includes(LLAVE) && !JSON.stringify(v.body).includes(CODIGO), 'ni la llave ni el código vuelven a la pantalla');
  });

  test('HiGestio: después de 8 códigos malos se bloquea un rato; la sesión de ejemplo no se conecta', async () => {
    entorno(conHiGestio);
    const id = await crearReal();
    for (let i = 0; i < 8; i++) assert.equal((await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: `malo-${i}` })).status, 403);
    assert.equal((await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO })).status, 429);
    const demo = await pedir('/api/sesion', {});
    assert.equal((await pedir(`/api/sesion/${demo.body.id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO })).status, 409);
  });

  test('Fapro: si la empresa no está, la página de enrolamiento; si está, solo con prueba de que es suya', async () => {
    entorno(conFapro);
    const otra = await crearReal({ empresaRut: RUT_SIN_FAPRO });
    const no = await pedir(`/api/sesion/${otra}/conexion/fapro`, {});
    assert.equal(no.status, 200);
    assert.deepEqual(no.body, { conectada: false, enrolamientoUrl: 'https://enrolamiento.example/apta' });

    const id = await crearReal();
    const sinPrueba = await pedir(`/api/sesion/${id}/conexion/fapro`, { rut: RUT_EMPRESA });
    assert.equal(sinPrueba.status, 403, 'saber el RUT no basta');
    assert.equal(sinPrueba.body.pideCodigo, true);
    entorno({ ...conFapro, FAPRO_CODIGOS: `${RUT_EMPRESA}:clave-fapro-789` });
    assert.equal((await pedir(`/api/sesion/${id}/conexion/fapro`, { rut: RUT_EMPRESA, codigo: 'mala' })).status, 403);
    const si = await pedir(`/api/sesion/${id}/conexion/fapro`, { rut: RUT_EMPRESA, codigo: 'clave-fapro-789' });
    assert.equal(si.status, 200, JSON.stringify(si.body));
    assert.deepEqual(si.body, { conectada: true, empresa: 'ALMACEN LA ESQUINA SPA', meses: 12, ventasMes: 4_760_000 });
    assert.equal((await pedir(`/api/sesion/${id}`)).body.conexiones.fapro, true);
  });
});

describe('empresa real: informe, voz y carpeta', () => {
  // HiGestio con el mismo RUT prueba que la empresa es suya: Fapro se conecta sin otro código.
  const conectarTodo = async () => {
    const id = await crearReal();
    assert.equal((await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO })).status, 200);
    const f = await pedir(`/api/sesion/${id}/conexion/fapro`, {});
    assert.equal(f.status, 200, JSON.stringify(f.body));
    return id;
  };

  test('el informe sale solo de lo conectado: sin Payku ni banco de ejemplo, y nada va a Anthropic', async () => {
    // Aunque el servidor tenga Claude en real, una empresa real no se manda a Anthropic.
    entorno({ ...conHiGestio, ...conFapro, MODO_CLAUDE: 'real', ANTHROPIC_API_KEY: 'sk-ant-de-prueba' });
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

  test('la voz queda apagada para una empresa real hasta que Danilo la prenda', async () => {
    entorno({ ...conHiGestio, MODO_ELEVENLABS: 'real', ELEVENLABS_API_KEY: 'sk_prueba', ELEVENLABS_AGENT_ID: 'agent_prueba' });
    const id = await crearReal();
    const t = await pedir(`/api/token?sesion=${id}`);
    assert.equal(t.status, 200);
    assert.equal(t.body.vozApagada, true);
    assert.equal(t.body.token, null);
    assert.ok(!llamadasAfuera.some((x) => x.url.includes('elevenlabs')), 'ni siquiera se pide el token');
  });

  test('la carpeta: solo con la orientación pagada; se descarga en HTML y se manda por Resend sin fingir', async () => {
    entorno({ ...conHiGestio, ...conFapro });
    const id = await conectarTodo();
    assert.equal((await pedir(`/api/sesion/${id}/carpeta?financista=bancoestado-fogape`)).status, 402);
    assert.equal((await pedir(`/api/sesion/${id}/carpeta?financista=no-existe`)).status, 404);
    assert.equal((await pedir(`/api/sesion/${id}/orientacion`, {})).body.pagado, true, 'Payku de prueba: se aprueba solo');

    const c = await pedir(`/api/sesion/${id}/carpeta?financista=corfo-credito-mipyme`);
    assert.equal(c.status, 200);
    assert.match(c.headers.get('content-type') ?? '', /text\/html/);
    for (const t of ['Carpeta para', 'Requisitos de', 'Documentos y cómo conseguirlos', 'Lo emite: SII', 'Sistema de ventas (ERP)', 'Almacén La Esquina SpA']) assert.ok(c.body.includes(t), t);
    assert.ok(!c.body.includes('<script'), 'sin scripts');
    const d = await pedir(`/api/sesion/${id}/carpeta?financista=corfo-credito-mipyme&descargar=1`);
    assert.match(d.headers.get('content-disposition') ?? '', /attachment; filename="carpeta-corfo-credito-mipyme.html"/);

    const sinCorreo = await pedir(`/api/sesion/${id}/carpeta/enviar`, { financista: 'corfo-credito-mipyme', correo: 'ejecutivo@example.com' });
    assert.equal(sinCorreo.status, 503, 'sin Resend configurado no se finge que salió');
    entorno({ ...conHiGestio, ...conFapro, RESEND_API_KEY: 're_de_prueba', CORREO_REMITENTE: 'Apta <apta@example.com>' });
    assert.equal((await pedir(`/api/sesion/${id}/carpeta/enviar`, { financista: 'corfo-credito-mipyme', correo: 'no-es-correo' })).status, 400);
    let enviado: any = null;
    let auth = '';
    resend = (init) => {
      enviado = JSON.parse(String(init?.body));
      auth = (init?.headers as Record<string, string>).Authorization;
      return respuesta(200, { id: 'email_123' });
    };
    const ok = await pedir(`/api/sesion/${id}/carpeta/enviar`, { financista: 'corfo-credito-mipyme', correo: 'ejecutivo@example.com' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual(ok.body, { enviado: true, a: 'ejecutivo@example.com', id: 'email_123' });
    assert.equal(auth, 'Bearer re_de_prueba');
    assert.deepEqual(enviado.to, ['ejecutivo@example.com']);
    assert.equal(enviado.from, 'Apta <apta@example.com>');
    assert.equal(enviado.reply_to, 'rosa@example.com', 'el banco le responde a la empresa');
    assert.equal(enviado.attachments[0].filename, 'carpeta-corfo-credito-mipyme.html');
    assert.match(Buffer.from(enviado.attachments[0].content, 'base64').toString('utf8'), /Carpeta para/);
    assert.ok(!JSON.stringify(ok.body).includes('re_de_prueba'), 'la key no vuelve');

    resend = () => respuesta(422, { message: 'dominio sin verificar' });
    const falla = await pedir(`/api/sesion/${id}/carpeta/enviar`, { financista: 'corfo-credito-mipyme', correo: 'ejecutivo@example.com' });
    assert.equal(falla.status, 502);
    assert.match(falla.body.error, /Resend respondió 422 \(dominio sin verificar\)/);
  });
});
