// Pruebas sin red del lado del banco (Apta, 06-12): la pyme comparte fuentes, un banco entra con su correo de
// empresa y el código de la demo, ve fichas anónimas y pide avanzar; el nombre y el RUT salen solo si la pyme
// acepta. HiGestio y Fapro van simulados con una empresa inventada (Almacén La Esquina); ningún dato real.
// Correr: npm run probar
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { crearServidor } from '../src/servidor.ts';
import { olvidarSesiones } from '../src/sesiones.ts';
import { olvidarIntentos } from '../src/conexiones.ts';
import { olvidarBanco } from '../src/banco.ts';
import { hoyEnChile } from '../src/caso-real.ts';
import { fapro, mesAnterior, ultimosMeses } from '../../senales/src/index.ts';

const VARIABLES = ['USE_MOCKS', 'MODO_FAPRO', 'MODO_PAYKU', 'MODO_FINTOC', 'MODO_CROMA', 'MODO_ELEVENLABS', 'MODO_HIGESTIO', 'MODO_CLAUDE', 'FAPRO_EMAIL', 'FAPRO_PASSWORD',
  'FAPRO_BASE_URL', 'HIGESTIO_API_URL', 'HIGESTIO_FINANCIAMIENTO_LLAVE', 'HIGESTIO_CODIGOS', 'RESEND_API_KEY',
  'CORREO_REMITENTE', 'DEMO_PANADERIA', 'VOZ_CON_DATOS_REALES', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ELEVENLABS_API_KEY', 'ELEVENLABS_AGENT_ID',
  'TOOL_SECRET', 'CASO', 'GRABAR', 'PAYKU_TOKEN_PUBLICO', 'PRECIO_ORIENTACION_CLP', 'PRECIO_DUDAS_CLP', 'CROMA_API_KEY', 'BANCO_CODIGO_DEMO'];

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
  meses: MESES.map((mes) => ({ mes, ventas: 900, total: 5_000_000, neto: 5_000_000, devuelto: 0, porDocumento: {}, porMedio: { efectivo: 2_000_000, debito: 3_000_000 }, aCredito: 0, anuladas: { ventas: 0, total: 0 } })),
  promedio: { ventas: 900, total: 5_000_000, neto: 5_000_000, devuelto: 0, aCredito: 0, porMedio: { efectivo: 2_000_000 } },
  concentracionTop1: null,
  generadoEl: new Date().toISOString(),
});

const respuesta = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

// La red queda bloqueada: solo localhost y lo que se simula aquí.
const fetchOriginal = globalThis.fetch;
const llamadasAfuera: { url: string; init?: RequestInit }[] = [];
let resend: (init?: RequestInit) => Response = () => respuesta(200, { id: 'email_de_prueba' });
let higestioRut: string | null = RUT_EMPRESA;
// El código que el dueño generó en HiGestio (Configuración → Conectar con Apta). HiGestio lo verifica.
const CODIGO_DEL_DUENO = 'APTA-7KQ2-X9F4';
let higestioCerrado = false;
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
  olvidarBanco();
  olvidarIntentos();
  fapro.olvidarSesion();
  llamadasAfuera.length = 0;
  higestioRut = RUT_EMPRESA;
  higestioCerrado = false;
  enCartera.clear();
  enCartera.add(RUT_NORMAL);
  vinculadas.length = 0;
});
afterEach(() => entorno());

const pedir = async (ruta: string, cuerpo?: unknown, metodo = cuerpo === undefined ? 'GET' : 'POST', token?: string) => {
  const headers: Record<string, string> = {};
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`${base}${ruta}`, { method: metodo, headers, ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }) });
  const texto = await r.text();
  let body: any = texto;
  try {
    body = JSON.parse(texto);
  } catch {
    /* no es JSON */
  }
  return { status: r.status, body, texto };
};

const DECLARADO = {
  nombre: 'Rosa Pérez', rut: '12.345.678-5', cargo: 'dueña', correo: 'rosa@example.com', empresaRut: RUT_EMPRESA, empresaNombre: 'Almacén La Esquina SpA',
  rubro: 'Almacén o minimarket', region: 'Biobío', desde: '2019', ventasMes: 5_500_000, medios: ['efectivo', 'débito'], registro: 'HiGestio', paraQue: 'comprar mercadería para diciembre',
};
const crearReal = async (extra: Record<string, unknown> = {}) => {
  const r = await pedir('/api/sesion', { monto: 8_000_000, plazoMeses: 24, declarado: { ...DECLARADO, ...extra } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id as string;
};
const ENTORNO_FUENTES = { HIGESTIO_CODIGOS: `${SUB}:${CODIGO}`, HIGESTIO_FINANCIAMIENTO_LLAVE: LLAVE, FAPRO_EMAIL: 'apta@example.com', FAPRO_PASSWORD: 'clave-de-prueba', BANCO_CODIGO_DEMO: 'codigo-de-prueba' };
let VERSION = '';

/** Una pyme con HiGestio conectado y, si se pide, también el SII. */
async function pymeConectada(conSii: boolean, extra: Record<string, unknown> = {}): Promise<string> {
  const id = await crearReal(extra);
  assert.equal((await pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: SUB, codigo: CODIGO })).status, 200);
  if (conSii) {
    if (!VERSION) VERSION = (await pedir('/api/terminos/sii')).body.version;
    const f = await pedir(`/api/sesion/${id}/conexion/fapro`, { acepta: true, versionTerminos: VERSION });
    assert.equal(f.status, 200, JSON.stringify(f.body));
  }
  return id;
}

async function entrarBanco(correo = 'analista@bancocordillera.cl'): Promise<string> {
  const r = await pedir('/api/banco/entrar', { correo, codigo: 'codigo-de-prueba' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.token as string;
}

describe('banco: entrar', () => {
  test('sin BANCO_CODIGO_DEMO da 503; con otro código 403; con correo personal o malo 400', async () => {
    assert.equal((await pedir('/api/banco/entrar', { correo: 'a@bancocordillera.cl', codigo: 'x' })).status, 503);
    entorno({ BANCO_CODIGO_DEMO: '' });
    assert.equal((await pedir('/api/banco/entrar', { correo: 'a@bancocordillera.cl', codigo: '' })).status, 503, 'vacío cuenta como faltante');
    entorno({ BANCO_CODIGO_DEMO: 'codigo-de-prueba' });
    assert.equal((await pedir('/api/banco/entrar', { correo: 'a@bancocordillera.cl', codigo: 'otro' })).status, 403);
    assert.equal((await pedir('/api/banco/entrar', { correo: 'a@bancocordillera.cl' })).status, 403);
    for (const c of ['alguien@gmail.com', 'alguien@Hotmail.com', 'a@outlook.com', 'a@yahoo.com', 'a@live.com', 'a@icloud.com', 'no-es-correo', '']) {
      assert.equal((await pedir('/api/banco/entrar', { correo: c, codigo: 'codigo-de-prueba' })).status, 400, c);
    }
    const ok = await pedir('/api/banco/entrar', { correo: 'Ana@BancoCordillera.cl', codigo: 'codigo-de-prueba' });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.institucion, 'bancocordillera.cl');
    assert.match(ok.body.token, /^[0-9a-f]{32,}$/);
  });

  test('sin token o con uno inventado todo da 401', async () => {
    entorno(ENTORNO_FUENTES);
    assert.equal((await pedir('/api/banco/pymes')).status, 401);
    assert.equal((await pedir('/api/banco/pymes', undefined, 'GET', 'inventado')).status, 401);
    assert.equal((await pedir('/api/banco/pymes/PY-AAAAAA')).status, 401);
    assert.equal((await pedir('/api/banco/pymes/PY-AAAAAA/avanzar', {})).status, 401);
  });
});

describe('banco: lo que comparte la pyme', () => {
  test('sin conectar nada: 409; fuente no conectada: 400; sin aceptar o sin fuentes: 400; sesión que no existe: 404', async () => {
    entorno(ENTORNO_FUENTES);
    const sola = await crearReal();
    assert.equal((await pedir(`/api/sesion/${sola}/compartir`, { fuentes: ['FA'], acepta: true }, 'PUT')).status, 409);
    assert.equal((await pedir('/api/sesion/no-existe/compartir', { fuentes: ['FA'], acepta: true }, 'PUT')).status, 404);
    assert.equal((await pedir('/api/sesion/no-existe/compartir')).status, 404);
    const id = await pymeConectada(false);
    const g = await pedir(`/api/sesion/${id}/compartir`);
    assert.equal(g.status, 200);
    assert.deepEqual(g.body.fuentesConectadas, ['VENTAS', 'CR']);
    assert.equal(g.body.compartido, false);
    assert.match(g.body.idAnonimo, /^PY-[0-9A-F]{6}$/);
    assert.equal((await pedir(`/api/sesion/${id}/compartir`)).body.idAnonimo, g.body.idAnonimo, 'el id no cambia');
    assert.equal((await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['FA'], acepta: true }, 'PUT')).status, 400, 'FA no está conectada');
    assert.equal((await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['VENTAS'] }, 'PUT')).status, 400, 'sin acepta');
    assert.equal((await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['VENTAS'], acepta: false }, 'PUT')).status, 400);
    assert.equal((await pedir(`/api/sesion/${id}/compartir`, { fuentes: [], acepta: true }, 'PUT')).status, 400);
    const ok = await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['VENTAS'], acepta: true }, 'PUT');
    assert.equal(ok.status, 200);
    assert.equal(ok.body.compartido, true);
    assert.deepEqual(ok.body.fuentes, ['VENTAS']);
    assert.ok(ok.body.desde);
  });

  test('una sesión que no compartió no sale en la lista y su ficha es 404; al dejar de compartir desaparece', async () => {
    entorno(ENTORNO_FUENTES);
    const id = await pymeConectada(false);
    const anonimo = (await pedir(`/api/sesion/${id}/compartir`)).body.idAnonimo;
    const token = await entrarBanco();
    assert.deepEqual((await pedir('/api/banco/pymes', undefined, 'GET', token)).body, { pymes: [] });
    assert.equal((await pedir(`/api/banco/pymes/${anonimo}`, undefined, 'GET', token)).status, 404);
    assert.equal((await pedir(`/api/banco/pymes/${anonimo}/avanzar`, {}, 'POST', token)).status, 404);
    await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['VENTAS'], acepta: true }, 'PUT');
    const lista = await pedir('/api/banco/pymes', undefined, 'GET', token);
    assert.equal(lista.body.pymes.length, 1);
    const fila = lista.body.pymes[0];
    assert.equal(fila.id, anonimo);
    assert.equal(fila.rubro, 'Almacén o minimarket');
    assert.equal(fila.region, 'Biobío');
    assert.deepEqual(fila.pide, { monto: 8_000_000, plazoMeses: 24 });
    assert.equal(fila.solicitud, null);
    assert.equal(typeof fila.dudasAbiertas, 'number');
    assert.equal(fila.ventasMes, 5_000_000, 'el promedio de la fuente compartida');
    assert.equal((await pedir(`/api/banco/pymes/${anonimo}`, undefined, 'GET', token)).status, 200);
    const baja = await pedir(`/api/sesion/${id}/compartir`, undefined, 'DELETE');
    assert.equal(baja.status, 200);
    assert.equal(baja.body.compartido, false);
    assert.deepEqual((await pedir('/api/banco/pymes', undefined, 'GET', token)).body, { pymes: [] });
    assert.equal((await pedir(`/api/banco/pymes/${anonimo}`, undefined, 'GET', token)).status, 404);
  });

  test('filtros: rubro, región y monto máximo', async () => {
    entorno(ENTORNO_FUENTES);
    const id = await pymeConectada(false);
    await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['VENTAS'], acepta: true }, 'PUT');
    const token = await entrarBanco();
    const n = async (q: string) => (await pedir(`/api/banco/pymes${q}`, undefined, 'GET', token)).body.pymes.length;
    assert.equal(await n('?rubro=&region=&montoMax='), 1);
    assert.equal(await n('?rubro=almacen%20o%20minimarket&region=biobio'), 1);
    assert.equal(await n('?rubro=Panadería'), 0);
    assert.equal(await n('?region=Ñuble'), 0);
    assert.equal(await n('?montoMax=8000000'), 1);
    assert.equal(await n('?montoMax=5000000'), 0);
  });

  test('compartir solo VENTAS no deja ver la serie del SII; con las dos, salen las dos', async () => {
    entorno(ENTORNO_FUENTES);
    const id = await pymeConectada(true);
    assert.deepEqual((await pedir(`/api/sesion/${id}/compartir`)).body.fuentesConectadas, ['FA', 'VENTAS', 'CR']);
    const estado = (await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['VENTAS'], acepta: true }, 'PUT')).body;
    const token = await entrarBanco();
    const ficha = await pedir(`/api/banco/pymes/${estado.idAnonimo}`, undefined, 'GET', token);
    assert.equal(ficha.status, 200);
    assert.deepEqual(ficha.body.ventas.map((v: any) => v.fuente), ['VENTAS']);
    assert.ok(!ficha.body.ventas.some((v: any) => v.fuente === 'FA'));
    assert.deepEqual(ficha.body.fuentesCompartidas, ['VENTAS']);
    assert.deepEqual(ficha.body.fuentesNoCompartidas, ['FA', 'CR']);
    const v = ficha.body.ventas[0];
    assert.equal(v.valores.length, v.meses.length);
    assert.equal(v.promedioMes, 5_000_000);
    assert.equal(ficha.body.identidad, null);
    assert.deepEqual(ficha.body.pide, { monto: 8_000_000, plazoMeses: 24, paraQue: 'comprar mercadería para diciembre' });

    await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['FA', 'VENTAS'], acepta: true }, 'PUT');
    const dos = await pedir(`/api/banco/pymes/${estado.idAnonimo}`, undefined, 'GET', token);
    assert.deepEqual(dos.body.ventas.map((x: any) => x.fuente), ['FA', 'VENTAS']);
  });
});

describe('banco: solicitudes e identidad', () => {
  test('avanzar dos veces no duplica; la identidad sale solo para la institución aceptada; rechazar la oculta', async () => {
    entorno(ENTORNO_FUENTES);
    const id = await pymeConectada(false);
    const estado = (await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['VENTAS'], acepta: true }, 'PUT')).body;
    const pyme = estado.idAnonimo;
    const A = await entrarBanco('uno@bancocordillera.cl');
    const B = await entrarBanco('otro@financieradelsur.cl');

    const primera = await pedir(`/api/banco/pymes/${pyme}/avanzar`, {}, 'POST', A);
    assert.equal(primera.status, 201);
    assert.deepEqual(primera.body, { solicitud: 'pedido' });
    const segunda = await pedir(`/api/banco/pymes/${pyme}/avanzar`, {}, 'POST', A);
    assert.equal(segunda.status, 200);
    assert.deepEqual(segunda.body, { solicitud: 'pedido' });
    const solicitudes = (await pedir(`/api/sesion/${id}/compartir`)).body.solicitudes;
    assert.equal(solicitudes.length, 1, 'no se duplica');
    assert.equal(solicitudes[0].institucion, 'bancocordillera.cl');
    assert.equal(solicitudes[0].estado, 'pedido');
    assert.match(solicitudes[0].id, /^q_[0-9a-f]{8}$/);

    assert.equal((await pedir(`/api/banco/pymes/${pyme}`, undefined, 'GET', A)).body.identidad, null, 'antes de aceptar');
    assert.equal((await pedir(`/api/banco/pymes/${pyme}`, undefined, 'GET', A)).body.solicitud, 'pedido');
    assert.equal((await pedir('/api/banco/pymes', undefined, 'GET', A)).body.pymes[0].solicitud, 'pedido');
    assert.equal((await pedir('/api/banco/pymes', undefined, 'GET', B)).body.pymes[0].solicitud, null);

    assert.equal((await pedir(`/api/sesion/${id}/solicitudes/q_inventada`, { respuesta: 'aceptar' })).status, 404);
    assert.equal((await pedir(`/api/sesion/${id}/solicitudes/${solicitudes[0].id}`, { respuesta: 'quizas' })).status, 400);
    const acepta = await pedir(`/api/sesion/${id}/solicitudes/${solicitudes[0].id}`, { respuesta: 'aceptar' });
    assert.equal(acepta.status, 200);
    assert.equal(acepta.body.solicitudes[0].estado, 'aceptado');

    const paraA = await pedir(`/api/banco/pymes/${pyme}`, undefined, 'GET', A);
    assert.deepEqual(paraA.body.identidad, { razonSocial: 'Almacén La Esquina SpA', rut: RUT_NORMAL, contacto: 'Rosa Pérez', correo: 'rosa@example.com' });
    assert.equal(paraA.body.solicitud, 'aceptado');
    const paraB = await pedir(`/api/banco/pymes/${pyme}`, undefined, 'GET', B);
    assert.equal(paraB.body.identidad, null, 'otra institución no ve la identidad');
    assert.ok(!paraB.texto.includes('Esquina') && !paraB.texto.includes('76111222') && !paraB.texto.includes('Rosa'));

    await pedir(`/api/sesion/${id}/solicitudes/${solicitudes[0].id}`, { respuesta: 'rechazar' });
    const rechazada = await pedir(`/api/banco/pymes/${pyme}`, undefined, 'GET', A);
    assert.equal(rechazada.body.identidad, null);
    assert.equal(rechazada.body.solicitud, 'rechazado');
  });

  test('el JSON del banco nunca trae el id de sesión, y antes de aceptar ni RUT ni razón social', async () => {
    entorno(ENTORNO_FUENTES);
    const id = await pymeConectada(true);
    const estado = (await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['FA', 'VENTAS', 'CR'], acepta: true }, 'PUT')).body;
    const token = await entrarBanco();
    await pedir(`/api/banco/pymes/${estado.idAnonimo}/avanzar`, {}, 'POST', token);
    const lista = await pedir('/api/banco/pymes', undefined, 'GET', token);
    const ficha = await pedir(`/api/banco/pymes/${estado.idAnonimo}`, undefined, 'GET', token);
    const avance = await pedir(`/api/banco/pymes/${estado.idAnonimo}/avanzar`, {}, 'POST', token);
    for (const r of [lista, ficha, avance]) {
      assert.ok(!r.texto.includes(id), 'ni el id de sesión');
      assert.ok(!r.texto.includes(RUT_NORMAL) && !r.texto.includes('76.111.222') && !r.texto.includes('76111222'), 'ni el RUT');
      assert.ok(!/esquina/i.test(r.texto), 'ni la razón social');
      assert.ok(!r.texto.includes('Rosa') && !r.texto.includes('rosa@example.com') && !r.texto.includes('12.345.678'), 'ni la persona');
      assert.ok(!/"traza"|trazaFuentes/.test(r.texto), 'ni la traza');
    }
  });

  test('DELETE saca la pyme de la lista y de las fichas al tiro, y volver a compartir la deja con su mismo id', async () => {
    entorno(ENTORNO_FUENTES);
    const id = await pymeConectada(false);
    const a = (await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['VENTAS'], acepta: true }, 'PUT')).body;
    await pedir(`/api/sesion/${id}/compartir`, undefined, 'DELETE');
    const b = (await pedir(`/api/sesion/${id}/compartir`, { fuentes: ['VENTAS'], acepta: true }, 'PUT')).body;
    assert.equal(b.idAnonimo, a.idAnonimo);
    const token = await entrarBanco();
    assert.equal((await pedir('/api/banco/pymes', undefined, 'GET', token)).body.pymes.length, 1);
  });
});
