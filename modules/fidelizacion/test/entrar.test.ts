import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://fidelizacion:local@localhost:55440/fidelizacion_test';
process.env.SESSION_SECRET = 'z'.repeat(40);

const { poolPropietario: pool, comoNegocio, comoSistema, pool: poolNegocio } = await import('../src/db.js');
const { migrar } = await import('../src/migrar.js');
const { crearApp } = await import('../src/app.js');
const { crearEnlace } = await import('../src/usuarios.js');
const { problemaDeClave } = await import('../src/seguridad.js');

let servidor: Server;
let url: string;
const form = { 'content-type': 'application/x-www-form-urlencoded' };
const post = (ruta: string, datos: Record<string, string>, cookie = '') =>
  fetch(`${url}${ruta}`, { method: 'POST', redirect: 'manual', headers: { ...form, ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(datos) });
const galleta = (r: Response) => r.headers.get('set-cookie')!.split(';')[0]!;
const entrar = (correo: string, clave: string) => post('/entrar', { correo, clave });

async function registrar(nombre: string, correo: string, clave = 'cafe-2026-uno') {
  const r = await post('/registro', { nombre, tu_nombre: 'Daniela', correo, clave, repite: clave });
  assert.equal(r.status, 200);
  const slug = (await r.text()).match(/data-destino="\/panel\/([^/"]+)\/ajustes"/)![1]!;
  return { slug, cookie: galleta(r) };
}

/** Invita desde Equipo y saca el token del enlace que se muestra cuando no hay correo configurado. */
async function invitar(dueño: { slug: string; cookie: string }, nombre: string, correo: string, rol = 'cajero') {
  const html = await (await post(`/panel/${dueño.slug}/equipo/invitar`, { nombre, correo, rol }, dueño.cookie)).text();
  return html.match(/\/clave\/([A-Za-z0-9_-]+)/)![1]!;
}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar();
  await new Promise<void>((listo) => { servidor = crearApp().listen(0, () => listo()); });
  url = `http://localhost:${(servidor.address() as any).port}`;
});
after(async () => { servidor.close(); await pool.end(); });

test('las reglas de la clave son las mismas que se ven en pantalla', () => {
  assert.match(problemaDeClave('corta1')!, /8 caracteres/);
  assert.match(problemaDeClave('sinnumeros')!, /letra y un número/);
  assert.match(problemaDeClave('12345678')!, /letra y un número/);
  assert.match(problemaDeClave('daniela2026', 'daniela@cafe.cl')!, /correo/);
  assert.equal(problemaDeClave('cafe-2026-uno', 'daniela@cafe.cl'), null);
});

test('entrar: la clave mala tiembla sin delatar si el correo existe, la buena lleva al panel', async () => {
  const d = await registrar('Café Entrar', 'daniela@entrar.cl');
  const mala = await entrar('daniela@entrar.cl', 'otra-clave-9');
  const nadie = await entrar('nadie@entrar.cl', 'otra-clave-9');
  assert.equal(mala.status, 401);
  assert.equal(nadie.status, 401);
  const [tm, tn] = [await mala.text(), await nadie.text()];
  assert.match(tm, /class="pase tiembla"/);
  const sin = (t: string, c: string) => t.replaceAll(c, '').replaceAll(encodeURIComponent(c), '');
  assert.equal(sin(tm, 'daniela@entrar.cl'), sin(tn, 'nadie@entrar.cl'), 'el mensaje no cambia según el correo');
  const buena = await entrar('DANIELA@entrar.cl', 'cafe-2026-uno');
  assert.equal(buena.status, 200);
  assert.match(await buena.text(), new RegExp(`data-destino="/panel/${d.slug}"`));
  assert.equal((await fetch(`${url}/panel/${d.slug}`, { headers: { cookie: galleta(buena) } })).status, 200);
});

test('invitación: la cajera crea su clave una sola vez y queda solo con la caja', async () => {
  const d = await registrar('Café Equipo', 'duena@equipo.cl');
  const token = await invitar(d, 'Camila', 'camila@equipo.cl');
  assert.equal((await fetch(`${url}/clave/${token}`)).status, 200);
  assert.equal((await post(`/clave/${token}`, { clave: 'camila2026', repite: 'camila2026' })).status, 400, 'contiene el correo');
  assert.equal((await post(`/clave/${token}`, { clave: 'caja-2026-ok', repite: 'otra-2026-ok' })).status, 400, 'no coinciden');
  const lista = await post(`/clave/${token}`, { clave: 'caja-2026-ok', repite: 'caja-2026-ok' });
  assert.equal(lista.status, 200);
  assert.match(await lista.text(), new RegExp(`data-destino="/panel/${d.slug}/caja"`));
  assert.equal((await post(`/clave/${token}`, { clave: 'caja-2026-ok', repite: 'caja-2026-ok' })).status, 410, 'sirve una vez');
  assert.equal((await fetch(`${url}/clave/${token}`)).status, 410);

  const cookie = galleta(await entrar('camila@equipo.cl', 'caja-2026-ok'));
  const panel = await fetch(`${url}/panel/${d.slug}`, { headers: { cookie }, redirect: 'manual' });
  assert.equal(panel.headers.get('location'), `/panel/${d.slug}/caja`);
  assert.equal((await fetch(`${url}/panel/${d.slug}/equipo`, { headers: { cookie } })).status, 403);
  assert.equal((await post(`/panel/${d.slug}/equipo/invitar`, { nombre: 'X', correo: 'x@equipo.cl', rol: 'dueno' }, cookie)).status, 403, 'un cajero no invita');
  assert.equal((await fetch(`${url}/panel/${d.slug}/caja`, { headers: { cookie } })).status, 200);

  // Quitar el acceso vale de inmediato, aunque la sesión siga firmada.
  const camila = (await pool.query(`SELECT id FROM usuarios WHERE correo = 'camila@equipo.cl'`)).rows[0].id;
  await post(`/panel/${d.slug}/equipo/quitar`, { id: camila }, d.cookie);
  assert.equal((await fetch(`${url}/panel/${d.slug}/caja`, { headers: { cookie } })).status, 401);
  assert.equal((await entrar('camila@equipo.cl', 'caja-2026-ok')).status, 401);
});

test('un correo sirve para un solo local y el dueño no se quita a sí mismo', async () => {
  const a = await registrar('Local A', 'a@solo.cl');
  const b = await registrar('Local B', 'b@solo.cl');
  const r = await post(`/panel/${b.slug}/equipo/invitar`, { nombre: 'A', correo: 'A@solo.cl', rol: 'cajero' }, b.cookie);
  assert.equal(r.status, 409);
  const yo = (await pool.query(`SELECT id FROM usuarios WHERE correo = 'a@solo.cl'`)).rows[0].id;
  assert.equal((await post(`/panel/${a.slug}/equipo/quitar`, { id: yo }, a.cookie)).status, 400);
  // B no puede quitarle el acceso a la dueña de A.
  await post(`/panel/${b.slug}/equipo/quitar`, { id: yo }, b.cookie);
  assert.equal((await pool.query('SELECT activo FROM usuarios WHERE id = $1', [yo])).rows[0].activo, true);
});

test('olvidé mi clave: misma respuesta para todos y el enlace cambia la clave', async () => {
  const d = await registrar('Café Olvido', 'olvido@cafe.cl');
  const [con, sin] = await Promise.all([post('/olvide', { correo: 'olvido@cafe.cl' }), post('/olvide', { correo: 'nadie@cafe.cl' })]);
  assert.equal(con.status, 200);
  const quitar = (t: string, c: string) => t.replaceAll(c, '').replaceAll(encodeURIComponent(c), '');
  assert.equal(quitar(await con.text(), 'olvido@cafe.cl'), quitar(await sin.text(), 'nadie@cafe.cl'), 'misma respuesta exista o no la cuenta');
  const usuario = (await pool.query(`SELECT * FROM usuarios WHERE correo = 'olvido@cafe.cl'`)).rows[0];
  const token = await comoSistema(() => crearEnlace(usuario, 'recuperar'));
  assert.equal((await post(`/clave/${token}`, { clave: 'nueva-2026-ok', repite: 'nueva-2026-ok' })).status, 200);
  assert.equal((await entrar('olvido@cafe.cl', 'cafe-2026-uno')).status, 401, 'la anterior ya no sirve');
  assert.match(await (await entrar('olvido@cafe.cl', 'nueva-2026-ok')).text(), new RegExp(`/panel/${d.slug}`));
  const vencido = await comoSistema(() => crearEnlace(usuario, 'recuperar'));
  await pool.query(`UPDATE enlaces_usuario SET vence_en = now() - interval '1 minute' WHERE usado_en IS NULL`);
  assert.equal((await fetch(`${url}/clave/${vencido}`)).status, 410);
});

test('equipo: copiar un enlace nuevo deja sin efecto el anterior, y el rol se cambia sin dejar al local sin dueño', async () => {
  (await import('../src/seguridad.js')).olvidarIntentos();
  const d = await registrar('Café Roles', 'duena@roles.cl');
  const viejo = await invitar(d, 'Javier', 'javier@roles.cl');
  const javier = (await pool.query(`SELECT id FROM usuarios WHERE correo = 'javier@roles.cl'`)).rows[0].id;
  const pendiente = await (await fetch(`${url}/panel/${d.slug}/equipo`, { headers: { cookie: d.cookie } })).text();
  assert.match(pendiente, /Javier todavía no entra/);
  assert.match(pendiente, /vence mañana|vence en 2 días/);

  const conEnlace = await (await post(`/panel/${d.slug}/equipo/enlace`, { id: javier }, d.cookie)).text();
  const nuevo = conEnlace.match(/\/clave\/([A-Za-z0-9_-]+)/)![1]!;
  assert.notEqual(nuevo, viejo);
  assert.equal((await fetch(`${url}/clave/${viejo}`)).status, 410, 'el enlace anterior ya no sirve');
  assert.equal((await fetch(`${url}/clave/${nuevo}`)).status, 200);

  assert.equal((await post(`/panel/${d.slug}/equipo/rol`, { id: javier, rol: 'dueno' }, d.cookie)).status, 200);
  assert.equal((await pool.query('SELECT rol FROM usuarios WHERE id = $1', [javier])).rows[0].rol, 'dueno');
  const yo = (await pool.query(`SELECT id FROM usuarios WHERE correo = 'duena@roles.cl'`)).rows[0].id;
  assert.equal((await post(`/panel/${d.slug}/equipo/rol`, { id: yo, rol: 'cajero' }, d.cookie)).status, 400, 'nadie se cambia a sí mismo');
  // Si la dueña perdiera el acceso, Javier sería el único dueño: no se le puede bajar.
  await pool.query('UPDATE usuarios SET activo = false WHERE id = $1', [yo]);
  await pool.query('UPDATE usuarios SET activo = true WHERE id = $1', [yo]);
  await pool.query(`UPDATE usuarios SET rol = 'cajero' WHERE id = $1`, [yo]);
  const ultimo = await post(`/panel/${d.slug}/equipo/rol`, { id: javier, rol: 'cajero' }, d.cookie);
  assert.notEqual((await pool.query('SELECT rol FROM usuarios WHERE id = $1', [javier])).rows[0].rol, 'cajero', 'el local no se queda sin dueño');
  assert.ok([403, 409].includes(ultimo.status));
  (await import('../src/seguridad.js')).olvidarIntentos();
});

test('cada negocio ve solo a su equipo', async () => {
  const a = await registrar('Equipo A', 'a@iso.cl');
  await registrar('Equipo B', 'b@iso.cl');
  const negocioA = (await pool.query('SELECT id FROM negocios WHERE slug = $1', [a.slug])).rows[0].id;
  const correos = await comoNegocio(negocioA, async () => (await poolNegocio.query('SELECT correo FROM usuarios')).rows.map((r) => r.correo));
  assert.deepEqual(correos, ['a@iso.cl']);
  const enlaces = await comoNegocio(negocioA, async () => (await poolNegocio.query('SELECT usuario_id FROM enlaces_usuario')).rows);
  assert.ok(enlaces.every(Boolean));
});

test('salir borra la sesión', async () => {
  const d = await registrar('Café Salir', 'salir@cafe.cl');
  const r = await post(`/panel/${d.slug}/salir`, {}, d.cookie);
  assert.equal(r.status, 303);
  assert.match(r.headers.get('set-cookie')!, /Max-Age=0/);
});

test('después de entrar vuelve a la página que pedía, si es suya y su rol la alcanza', async () => {
  const d = await registrar('Café Volver', 'volver@cafe.cl');
  const sinSesion = await fetch(`${url}/panel/${d.slug}/equipo`);
  assert.equal(sinSesion.status, 401);
  assert.match(await sinSesion.text(), new RegExp(`name="volver" value="/panel/${d.slug}/equipo"`));
  const destino = async (volver: string) => ((await (await post('/entrar', { correo: 'volver@cafe.cl', clave: 'cafe-2026-uno', volver })).text()).match(/data-destino="([^"]+)"/) ?? [])[1];
  assert.equal(await destino(`/panel/${d.slug}/equipo`), `/panel/${d.slug}/equipo`);
  assert.equal(await destino('//sitio-ajeno.com/x'), `/panel/${d.slug}`, 'no sale del sitio');
  assert.equal(await destino('/panel/otro-local/ajustes'), `/panel/${d.slug}`, 'no salta a otro local');
});

test('al salir, la entrada lo dice', async () => {
  assert.match(await (await fetch(`${url}/entrar?salio=1`)).text(), /Saliste del panel/);
});

test('crear cuenta marca el campo con problema y, si el correo existe, ofrece entrar', async () => {
  const sinNombre = await post('/registro', { nombre: 'Local', tu_nombre: '', correo: 'x@campo.cl', clave: 'cafe-2026-uno' });
  assert.equal(sinNombre.status, 400);
  const h1 = await sinNombre.text();
  assert.match(h1, /id="tu_nombre" class="campo mal"/);
  assert.match(h1, /data-pasos="1"/);
  const malaClave = await post('/registro', { nombre: 'Local', tu_nombre: 'Ana', correo: 'x@campo.cl', clave: 'corta' });
  const h2 = await malaClave.text();
  assert.match(h2, /data-pasos="2"/, 'el error de clave abre el paso 2');
  assert.match(h2, /id="clave" class="campo mal"/);
  // Otra IP: este archivo ya gastó el límite de 10 altas por hora de la suya.
  const desdeOtraIp = (datos: Record<string, string>) => fetch(`${url}/registro`, { method: 'POST', headers: { ...form, 'x-forwarded-for': '10.9.9.9' }, body: new URLSearchParams(datos) });
  assert.equal((await desdeOtraIp({ nombre: 'Local Existe', tu_nombre: 'Ana', correo: 'existe@campo.cl', clave: 'cafe-2026-uno' })).status, 200);
  const repetido = await desdeOtraIp({ nombre: 'Otro', tu_nombre: 'Ana', correo: 'existe@campo.cl', clave: 'cafe-2026-uno' });
  assert.equal(repetido.status, 409);
  assert.match(await repetido.text(), /href="\/entrar\?correo=existe%40campo.cl"/);
});

test('cambiar la clave cierra las sesiones abiertas, avisa al entrar y la invitación dice quién invitó', async () => {
  const d = await registrar('Café Sesiones', 'sesiones@cafe.cl');
  assert.equal((await fetch(`${url}/panel/${d.slug}`, { headers: { cookie: d.cookie } })).status, 200);
  const usuario = (await pool.query(`SELECT * FROM usuarios WHERE correo = 'sesiones@cafe.cl'`)).rows[0];
  const token = await comoSistema(() => crearEnlace(usuario, 'recuperar'));
  const nueva = await post(`/clave/${token}`, { clave: 'otra-clave-2026' });
  assert.equal(nueva.status, 200, 'ya no hace falta repetir la clave');
  const vieja = await fetch(`${url}/panel/${d.slug}`, { headers: { cookie: d.cookie } });
  assert.equal(vieja.status, 401, 'la sesión de antes del cambio ya no sirve');
  assert.match(await vieja.text(), /Tu clave cambió/);
  assert.equal((await fetch(`${url}/panel/${d.slug}`, { headers: { cookie: galleta(nueva) } })).status, 200, 'la nueva sí');

  const inv = await invitar({ slug: d.slug, cookie: galleta(nueva) }, 'Rocío', 'rocio@sesiones.cl');
  assert.match(await (await fetch(`${url}/clave/${inv}`)).text(), /Daniela te invitó a Café Sesiones como cajero/);
});

test('olvidé mi clave: un correo mal escrito se marca en el campo', async () => {
  const r = await post('/olvide', { correo: 'sin-arroba' });
  assert.equal(r.status, 400);
  assert.match(await r.text(), /class="campo mal"/);
});
