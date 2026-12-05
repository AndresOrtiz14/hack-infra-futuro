// Entrar con Google. No hay cómo pedirle a Google un token de verdad en una prueba: se reemplaza solo el
// verificador (la firma, el aud y el vencimiento los revisa la librería oficial). Todo lo demás corre de verdad:
// el nonce, quién entra, quién no, vincular y desvincular.
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://fidelizacion:local@localhost:55440/fidelizacion_test';
process.env.SESSION_SECRET = 'z'.repeat(40);
process.env.GOOGLE_CLIENT_ID = 'cliente-de-prueba.apps.googleusercontent.com';

const { poolPropietario: pool } = await import('../src/db.js');
const { migrar } = await import('../src/migrar.js');
const { crearApp } = await import('../src/app.js');
const { usarVerificadorGoogle } = await import('../src/entrar-google.js');
const { olvidarIntentos } = await import('../src/seguridad.js');

// Un "token" de prueba es el JSON de lo que diría Google. El verificador falso exige el aud correcto, como el real.
const tokenDe = (d: { sub: string; correo: string; verificado?: boolean; nonce: string; aud?: string }) =>
  JSON.stringify({ aud: process.env.GOOGLE_CLIENT_ID, verificado: true, ...d });
usarVerificadorGoogle(async (token, cliente) => {
  try {
    const d = JSON.parse(token);
    if (d.aud !== cliente) return null;
    return { sub: d.sub, correo: String(d.correo).toLowerCase(), verificado: d.verificado, nonce: d.nonce };
  } catch { return null; }
});

let servidor: Server;
let url: string;
const form = { 'content-type': 'application/x-www-form-urlencoded' };
const post = (ruta: string, datos: Record<string, string>, cookie = '') =>
  fetch(`${url}${ruta}`, { method: 'POST', redirect: 'manual', headers: { ...form, ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(datos) });
const get = (ruta: string, cookie = '') => fetch(`${url}${ruta}`, { redirect: 'manual', headers: cookie ? { cookie } : {} });
/** Las cookies que deja una respuesta, como las guardaría el navegador (las que se borran no quedan). */
const galletas = (r: Response) => r.headers.getSetCookie().map((c) => c.split(';')[0]!).filter((c) => !c.endsWith('='));
const sesionDe = (r: Response) => galletas(r).find((c) => c.startsWith('sesion='))!;

/** Abre una página con el botón y devuelve el nonce y su cookie, como haría el navegador. */
async function nonceDe(ruta: string, cookie = '') {
  const r = await get(ruta, cookie);
  const g = galletas(r).find((c) => c.startsWith('g_nonce='));
  assert.ok(g, `${ruta} deja la cookie del nonce`);
  const html = await r.text();
  const nonce = html.match(/nonce: "([A-Za-z0-9_-]+)"/)![1]!;
  assert.equal(g, `g_nonce=${nonce}`);
  return { nonce, cookie: g, html };
}

async function registrar(nombre: string, correo: string, clave = 'cafe-2026-uno') {
  const r = await post('/registro', { nombre, tu_nombre: 'Daniela', correo, clave, repite: clave });
  assert.equal(r.status, 200);
  const slug = (await r.text()).match(/data-destino="\/panel\/([^/"]+)\/ajustes"/)![1]!;
  return { slug, cookie: sesionDe(r) };
}

/** Entra con Google desde /entrar: abre la página, elige la cuenta y manda el token. */
async function conGoogle(d: { sub: string; correo: string; verificado?: boolean }) {
  const { nonce, cookie } = await nonceDe('/entrar');
  return post('/entrar/google', { credencial: tokenDe({ ...d, nonce }) }, cookie);
}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar();
  await new Promise<void>((listo) => { servidor = crearApp().listen(0, () => listo()); });
  url = `http://localhost:${(servidor.address() as any).port}`;
});
beforeEach(() => { olvidarIntentos(); });
after(async () => { usarVerificadorGoogle(null); delete process.env.GOOGLE_CLIENT_ID; servidor.close(); await pool.end(); });

test('el botón de Google aparece en entrar, crear cuenta e invitación', async () => {
  for (const ruta of ['/entrar', '/registro']) {
    const { html } = await nonceDe(ruta);
    assert.match(html, /data-g-boton/);
    assert.match(html, /accounts\.google\.com\/gsi\/client/);
    assert.match(html, /cliente-de-prueba\.apps\.googleusercontent\.com/);
  }
});

test('sin la llave de Google no hay botón y la puerta rechaza', async () => {
  const llave = process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_ID;
  try {
    const r = await get('/entrar');
    assert.equal(r.headers.getSetCookie().some((c) => c.startsWith('g_nonce=')), false);
    assert.doesNotMatch(await r.text(), /data-g-boton/);
    const intento = await post('/entrar/google', { credencial: tokenDe({ sub: 's0', correo: 'a@b.cl', nonce: 'x' }) }, 'g_nonce=x');
    assert.equal(intento.status, 401);
  } finally { process.env.GOOGLE_CLIENT_ID = llave; }
});

test('quien tiene usuario con ese correo entra con Google y queda vinculado', async () => {
  const d = await registrar('Café Google', 'daniela@google-uno.cl');
  const r = await conGoogle({ sub: 'sub-daniela', correo: 'Daniela@Google-Uno.cl' });
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, new RegExp(`data-destino="/panel/${d.slug}"`));
  const sesion = sesionDe(r);
  assert.equal((await get(`/panel/${d.slug}`, sesion)).status, 200);
  const { rows } = await pool.query("SELECT google_sub, google_correo FROM usuarios WHERE correo = 'daniela@google-uno.cl'");
  assert.deepEqual(rows[0], { google_sub: 'sub-daniela', google_correo: 'daniela@google-uno.cl' });
});

test('Google no crea personas: un correo sin cuenta no entra', async () => {
  const r = await conGoogle({ sub: 'sub-extrano', correo: 'extrano@gmail.com' });
  assert.equal(r.status, 401);
  assert.match(await r.text(), /no entra a ningún local con Google/);
  assert.equal(r.headers.getSetCookie().some((c) => c.startsWith('sesion=') && !c.startsWith('sesion=;')), false);
  assert.equal((await pool.query("SELECT 1 FROM usuarios WHERE correo = 'extrano@gmail.com'")).rowCount, 0);
});

test('el correo que Google no verificó no sirve', async () => {
  await registrar('Café Sin Verificar', 'dueno@sin-verificar.cl');
  const r = await conGoogle({ sub: 'sub-falso', correo: 'dueno@sin-verificar.cl', verificado: false });
  assert.equal(r.status, 401);
  assert.equal((await pool.query("SELECT google_sub FROM usuarios WHERE correo = 'dueno@sin-verificar.cl'")).rows[0].google_sub, null);
});

test('sin el nonce de la página, o con uno ajeno, o reusado, no entra', async () => {
  await registrar('Café Nonce', 'dueno@nonce.cl');
  const { nonce, cookie } = await nonceDe('/entrar');
  const token = tokenDe({ sub: 'sub-nonce', correo: 'dueno@nonce.cl', nonce });
  assert.equal((await post('/entrar/google', { credencial: token })).status, 401, 'sin cookie');
  assert.equal((await post('/entrar/google', { credencial: token }, 'g_nonce=otro')).status, 401, 'cookie de otra página');
  const bien = await post('/entrar/google', { credencial: token }, cookie);
  assert.equal(bien.status, 200);
  assert.ok(bien.headers.getSetCookie().some((c) => c.startsWith('g_nonce=;')), 'el nonce se gasta');
  // Un token para otra aplicación (otro aud) no sirve aunque traiga el nonce correcto.
  const otra = await nonceDe('/entrar');
  assert.equal((await post('/entrar/google', { credencial: tokenDe({ sub: 'sub-nonce', correo: 'dueno@nonce.cl', nonce: otra.nonce, aud: 'otra-app' }) }, otra.cookie)).status, 401);
});

test('una persona vinculada entra por su cuenta de Google aunque cambie el correo de Google', async () => {
  const d = await registrar('Café Vinculado', 'dueno@vinculado.cl');
  assert.equal((await conGoogle({ sub: 'sub-vinculado', correo: 'dueno@vinculado.cl' })).status, 200);
  const r = await conGoogle({ sub: 'sub-vinculado', correo: 'otro-correo@gmail.com' });
  assert.equal(r.status, 200);
  assert.match(await r.text(), new RegExp(`/panel/${d.slug}`));
  // Otra cuenta de Google con el mismo correo no se lleva a esta persona.
  assert.equal((await conGoogle({ sub: 'sub-intruso', correo: 'dueno@vinculado.cl' })).status, 401);
});

test('quien perdió el acceso no entra con Google', async () => {
  const d = await registrar('Café Equipo G', 'duena@equipo-g.cl');
  const html = await (await post(`/panel/${d.slug}/equipo/invitar`, { nombre: 'Pablo', correo: 'pablo@equipo-g.cl', rol: 'cajero' }, d.cookie)).text();
  const token = html.match(/\/clave\/([A-Za-z0-9_-]+)/)![1]!;
  const inv = await nonceDe(`/clave/${token}`);
  assert.match(inv.html, /o crea una clave/);
  const aceptar = await post(`/clave/${token}/google`, { credencial: tokenDe({ sub: 'sub-pablo', correo: 'pablo@equipo-g.cl', nonce: inv.nonce }) }, inv.cookie);
  assert.equal(aceptar.status, 200);
  assert.match(await aceptar.text(), /Desde ahora entras con Google/);
  const id = (await pool.query("SELECT id FROM usuarios WHERE correo = 'pablo@equipo-g.cl'")).rows[0].id;
  // En Equipo ya no aparece como invitación pendiente.
  const equipo = await (await get(`/panel/${d.slug}/equipo`, d.cookie)).text();
  assert.match(equipo, /pablo@equipo-g\.cl · con Google/);
  assert.doesNotMatch(equipo, /Pablo todavía no entra/);
  await post(`/panel/${d.slug}/equipo/quitar`, { id }, d.cookie);
  assert.equal((await conGoogle({ sub: 'sub-pablo', correo: 'pablo@equipo-g.cl' })).status, 401);
});

test('la invitación con Google exige la cuenta del correo invitado y sirve una vez', async () => {
  const d = await registrar('Café Invita G', 'duena@invita-g.cl');
  const html = await (await post(`/panel/${d.slug}/equipo/invitar`, { nombre: 'Rosa', correo: 'rosa@invita-g.cl', rol: 'cajero' }, d.cookie)).text();
  const token = html.match(/\/clave\/([A-Za-z0-9_-]+)/)![1]!;
  const a = await nonceDe(`/clave/${token}`);
  const otra = await post(`/clave/${token}/google`, { credencial: tokenDe({ sub: 'sub-rosa', correo: 'rosa.personal@gmail.com', nonce: a.nonce }) }, a.cookie);
  assert.equal(otra.status, 400);
  assert.match(await otra.text(), /la invitación es para rosa@invita-g\.cl/);
  const b = await nonceDe(`/clave/${token}`);
  const bien = await post(`/clave/${token}/google`, { credencial: tokenDe({ sub: 'sub-rosa', correo: 'rosa@invita-g.cl', nonce: b.nonce }) }, b.cookie);
  assert.equal(bien.status, 200);
  assert.match(await bien.text(), new RegExp(`data-destino="/panel/${d.slug}/caja"`), 'la cajera va a la caja');
  const c = await nonceDe('/entrar');
  assert.equal((await post(`/clave/${token}/google`, { credencial: tokenDe({ sub: 'sub-rosa', correo: 'rosa@invita-g.cl', nonce: c.nonce }) }, c.cookie)).status, 410);
});

test('crear un local con Google: sin clave, con el correo de Google, y no dos veces', async () => {
  const { nonce, cookie } = await nonceDe('/registro');
  assert.match(await (await get('/registro')).text(), /id="registro"/);
  const r = await post('/registro', { nombre: 'Café Nuevo G', tu_nombre: 'Marta', correo: '', clave: '', credencial: tokenDe({ sub: 'sub-marta', correo: 'marta@gmail.com', nonce }) }, cookie);
  assert.equal(r.status, 200);
  const slug = (await r.text()).match(/data-destino="\/panel\/([^/"]+)\/ajustes"/)![1]!;
  assert.equal((await get(`/panel/${slug}`, sesionDe(r))).status, 200);
  const u = (await pool.query("SELECT clave_hash, google_sub, rol FROM usuarios WHERE correo = 'marta@gmail.com'")).rows[0];
  assert.deepEqual(u, { clave_hash: null, google_sub: 'sub-marta', rol: 'dueno' });
  // Sin clave, entrar con correo y clave no abre nada.
  assert.equal((await post('/entrar', { correo: 'marta@gmail.com', clave: 'cualquier-1' })).status, 401);
  const otra = await nonceDe('/registro');
  const repetido = await post('/registro', { nombre: 'Otro Café', tu_nombre: 'Marta', credencial: tokenDe({ sub: 'sub-marta', correo: 'marta@gmail.com', nonce: otra.nonce }) }, otra.cookie);
  assert.equal(repetido.status, 409);
});

test('Tu cuenta: vincular, no desvincular sin clave, desvincular con clave y no volver a ligarse solo', async () => {
  const d = await registrar('Café Cuenta', 'duena@cuenta.cl');
  const vista = await nonceDe(`/panel/${d.slug}/cuenta`, d.cookie);
  assert.match(vista.html, /Vincula tu cuenta de Google/);
  // La cuenta de Google puede tener otro correo: quien la vincula ya está adentro.
  const v = await post(`/panel/${d.slug}/cuenta/google`, { credencial: tokenDe({ sub: 'sub-cuenta', correo: 'duena.personal@gmail.com', nonce: vista.nonce }) }, `${d.cookie}; ${vista.cookie}`);
  assert.equal(v.status, 303);
  const tras = await (await get(`/panel/${d.slug}/cuenta?listo=vinculada`, d.cookie)).text();
  assert.match(tras, /Vinculada con <b>duena\.personal@gmail\.com<\/b>/);
  assert.match(tras, /Desvincular Google/);
  assert.equal((await conGoogle({ sub: 'sub-cuenta', correo: 'duena.personal@gmail.com' })).status, 200);
  // Otra persona no puede vincular la misma cuenta de Google.
  const e2 = await registrar('Café Cuenta Dos', 'otra@cuenta.cl');
  const vista2 = await nonceDe(`/panel/${e2.slug}/cuenta`, e2.cookie);
  assert.equal((await post(`/panel/${e2.slug}/cuenta/google`, { credencial: tokenDe({ sub: 'sub-cuenta', correo: 'duena.personal@gmail.com', nonce: vista2.nonce }) }, `${e2.cookie}; ${vista2.cookie}`)).status, 409);
  // Desvincular: ya no entra con Google, y su correo solo tampoco la vuelve a ligar.
  assert.equal((await post(`/panel/${d.slug}/cuenta/desvincular`, {}, d.cookie)).status, 303);
  assert.equal((await conGoogle({ sub: 'sub-cuenta', correo: 'duena.personal@gmail.com' })).status, 401);
  assert.equal((await conGoogle({ sub: 'sub-cuenta-2', correo: 'duena@cuenta.cl' })).status, 401);
  // Quien solo tiene Google no puede desvincularlo: se quedaría sin cómo entrar.
  const { nonce, cookie } = await nonceDe('/registro');
  const sinClave = await post('/registro', { nombre: 'Café Solo G', tu_nombre: 'Inés', credencial: tokenDe({ sub: 'sub-ines', correo: 'ines@gmail.com', nonce }) }, cookie);
  const slug = (await sinClave.text()).match(/data-destino="\/panel\/([^/"]+)\/ajustes"/)![1]!;
  const sesion = sesionDe(sinClave);
  assert.match(await (await get(`/panel/${slug}/cuenta`, sesion)).text(), /primero crea una clave/);
  assert.equal((await post(`/panel/${slug}/cuenta/desvincular`, {}, sesion)).status, 400);
});

test('el cajero alcanza Tu cuenta pero sigue sin ver lo del dueño', async () => {
  const d = await registrar('Café Cajero G', 'duena@cajero-g.cl');
  const html = await (await post(`/panel/${d.slug}/equipo/invitar`, { nombre: 'Tito', correo: 'tito@cajero-g.cl', rol: 'cajero' }, d.cookie)).text();
  const token = html.match(/\/clave\/([A-Za-z0-9_-]+)/)![1]!;
  const r = await post(`/clave/${token}`, { clave: 'caja-segura-2026' });
  assert.equal(r.status, 200);
  const sesion = sesionDe(r);
  assert.equal((await get(`/panel/${d.slug}/cuenta`, sesion)).status, 200);
  assert.equal((await get(`/panel/${d.slug}/ajustes`, sesion)).status, 403);
});
