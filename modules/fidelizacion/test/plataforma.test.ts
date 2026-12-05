import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://fidelizacion:local@localhost:55440/fidelizacion_test';
process.env.SESSION_SECRET = 'y'.repeat(40);

const { poolPropietario: pool } = await import('../src/db.js');
const { migrar } = await import('../src/migrar.js');
const { crearApp } = await import('../src/app.js');
const { hashLlave } = await import('../src/seguridad.js');

let servidor: Server;
let url: string;
const form = { 'content-type': 'application/x-www-form-urlencoded' };
const json = { 'content-type': 'application/json' };

async function inscribir(nombre: string, correo: string) {
  const r = await fetch(`${url}/registro`, { method: 'POST', redirect: 'manual', headers: form, body: new URLSearchParams({ nombre, tu_nombre: 'Dueña', correo, clave: 'clave-larga-2026' }) });
  assert.equal(r.status, 200);
  const slug = (await r.text()).match(/data-destino="\/panel\/([^/"]+)\/ajustes"/)![1]!;
  return { slug, sesion: r.headers.get('set-cookie')!.split(';')[0]! };
}
const ajuste = (n: { slug: string; sesion: string }, accion: string, datos: Record<string, string>) =>
  fetch(`${url}/panel/${n.slug}/ajustes/${accion}`, { method: 'POST', headers: { ...form, cookie: n.sesion }, body: new URLSearchParams(datos) });
async function crearLlave(n: { slug: string; sesion: string }) {
  const html = await (await ajuste(n, 'conexion', { nombre: 'Caja', tipo: 'generica' })).text();
  return html.match(/<code id="llave">([^<]+)/)![1]!;
}
const venta = (id: string, codigo?: string) => ({
  externo_id: id, fecha: '2026-11-10T12:00:00Z', total: 1000, codigo_cliente: codigo,
  items: [{ nombre: 'Pan', categoria: 'Panadería', cantidad: 1, precio_unitario: 1000, total: 1000 }],
});
const enviar = (llave: string, cuerpo: object) => fetch(`${url}/v1/ventas`, { method: 'POST', headers: { ...json, 'x-api-key': llave }, body: JSON.stringify(cuerpo) });
async function cliente(slug: string, llave: string, telefono: string) {
  await fetch(`${url}/v1/clientes`, { method: 'POST', headers: { ...json, 'x-api-key': llave }, body: JSON.stringify({ nombre: 'Ana', correo: 'a@b.cl', telefono }) });
  await pool.query('UPDATE clientes SET acepto_datos_en = now() WHERE telefono = $1', [telefono]);
  return (await pool.query('SELECT c.* FROM clientes c JOIN negocios n ON n.id = c.negocio_id WHERE n.slug = $1 AND c.telefono = $2', [slug, telefono])).rows[0];
}

const llaveIntegrador = 'int_a';
const llaveOtro = 'int_b';
const integrador = (ruta: string, llave: string, cuerpo: object = {}) =>
  fetch(`${url}/v1/integrador/${ruta}`, { method: 'POST', headers: { ...json, 'x-integrador-key': llave }, body: JSON.stringify(cuerpo) });

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar();
  await pool.query(`INSERT INTO integradores (nombre, llave_hash) VALUES ('Integrador A',$1),('Otro',$2)`, [hashLlave(llaveIntegrador), hashLlave(llaveOtro)]);
  await new Promise<void>((listo) => { servidor = crearApp().listen(0, () => listo()); });
  url = `http://localhost:${(servidor.address() as any).port}`;
});
after(async () => { servidor.close(); await pool.end(); });

test('dos negocios con el mismo nombre quedan separados y el correo no se repite', async () => {
  const a = await inscribir('Café Único', 'a@uno.cl');
  const b = await inscribir('Café Único', 'b@uno.cl');
  assert.notEqual(a.slug, b.slug);
  const r = await fetch(`${url}/registro`, { method: 'POST', headers: form, body: new URLSearchParams({ nombre: 'X', tu_nombre: 'Otra', correo: 'A@uno.cl', clave: 'clave-larga-2026' }) });
  assert.equal(r.status, 409);
  const entrar = await fetch(`${url}/entrar`, { method: 'POST', redirect: 'manual', headers: form, body: new URLSearchParams({ correo: 'A@uno.cl', clave: 'clave-larga-2026' }) });
  assert.equal(entrar.status, 200);
  assert.match(await entrar.text(), new RegExp(`data-destino="/panel/${a.slug}"`));
});

test('un negocio no alcanza nada de otro', async () => {
  const a = await inscribir('Negocio A', 'a@a.cl');
  const b = await inscribir('Negocio B', 'b@b.cl');
  await ajuste(a, 'programa', { nombre: 'P', premio: 'X', meta: '5', modo: 'por_compra', categoria: '', canal: '', monto_minimo: '0' });
  await ajuste(b, 'programa', { nombre: 'P', premio: 'X', meta: '5', modo: 'por_compra', categoria: '', canal: '', monto_minimo: '0' });
  const [llaveA, llaveB] = [await crearLlave(a), await crearLlave(b)];
  const clienteB = await cliente(b.slug, llaveB, '+56911111111');

  assert.equal((await fetch(`${url}/panel/${b.slug}`, { headers: { cookie: a.sesion } })).status, 401, 'sesión ajena');
  assert.equal((await fetch(`${url}/panel/${a.slug}/clientes/${clienteB.id}`, { headers: { cookie: a.sesion } })).status, 404, 'cliente ajeno');
  assert.equal((await fetch(`${url}/v1/clientes?id=${clienteB.codigo}`, { headers: { 'x-api-key': llaveA } })).status, 404, 'QR ajeno por API');

  const r = await (await enviar(llaveA, venta('x1', clienteB.codigo))).json() as any;
  assert.equal(r.resultados[0].cliente_id, null, 'una venta de A no suma a un cliente de B');

  await enviar(llaveB, venta('x1', clienteB.codigo));
  const { rows } = await pool.query(`SELECT COUNT(*)::int n FROM compras WHERE externo_id = 'x1'`);
  assert.equal(rows[0].n, 2, 'el mismo id de venta convive en dos negocios');

  const compraA = (await pool.query(`SELECT v.id FROM compras v JOIN negocios n ON n.id = v.negocio_id WHERE n.slug = $1`, [a.slug])).rows[0].id;
  const ligar = await fetch(`${url}/panel/${a.slug}/caja/vincular`, { method: 'POST', headers: { ...form, cookie: a.sesion }, body: new URLSearchParams({ codigo: clienteB.codigo, compra: compraA }) });
  assert.equal(ligar.status, 409, 'no se liga a un cliente ajeno');

  const programaB = (await pool.query(`SELECT p.id, p.activo FROM programas p JOIN negocios n ON n.id = p.negocio_id WHERE n.slug = $1`, [b.slug])).rows[0];
  await ajuste(a, 'programa-estado', { id: programaB.id });
  assert.equal((await pool.query('SELECT activo FROM programas WHERE id = $1', [programaB.id])).rows[0].activo, true, 'programa ajeno intacto');

  const conexionB = (await pool.query(`SELECT c.id FROM conexiones c JOIN negocios n ON n.id = c.negocio_id WHERE n.slug = $1`, [b.slug])).rows[0];
  await ajuste(a, 'conexion-revocar', { id: conexionB.id });
  assert.equal((await enviar(llaveB, venta('x2'))).status, 201, 'llave ajena sigue viva');

  const csv = await (await fetch(`${url}/panel/${a.slug}/compras.csv`, { headers: { cookie: a.sesion } })).text();
  assert.ok(!csv.includes('+56911111111'), 'el CSV no trae clientes ajenos');
});

test('ajustes: un programa se edita sin tocar los sellos que ya existen, y otro local no lo alcanza', async () => {
  const n = await inscribir('Editable', 'ed@ed.cl');
  const otro = await inscribir('Ajeno', 'aj@aj.cl');
  const base = { nombre: 'Panes', premio: 'Un pan gratis', meta: '5', modo: 'por_compra', categoria: '', canal: '', monto_minimo: '0', sellos_iniciales: '0', vigencia_sellos_dias: '180', vigencia_premio_dias: '30' };
  const creado = await fetch(`${url}/panel/${n.slug}/ajustes/programa`, { method: 'POST', redirect: 'manual', headers: { ...form, cookie: n.sesion }, body: new URLSearchParams(base) });
  assert.equal(creado.status, 303);
  const { rows: [prog] } = await pool.query(`SELECT p.id FROM programas p JOIN negocios n ON n.id = p.negocio_id WHERE n.slug = $1 AND p.nombre = 'Panes'`, [n.slug]);

  const editar = (quien: { slug: string; sesion: string }, datos: Record<string, string>) =>
    fetch(`${url}/panel/${quien.slug}/ajustes/programa/${prog.id}`, { method: 'POST', redirect: 'manual', headers: { ...form, cookie: quien.sesion }, body: new URLSearchParams(datos) });
  assert.equal((await editar(n, { ...base, premio: 'Dos panes gratis', meta: '8', monto_minimo: '1500' })).status, 303);
  const { rows: [despues] } = await pool.query('SELECT premio, meta, monto_minimo FROM programas WHERE id = $1', [prog.id]);
  assert.deepEqual(despues, { premio: 'Dos panes gratis', meta: 8, monto_minimo: 1500 });
  assert.equal((await editar(n, { ...base, meta: '0' })).status, 400, 'la meta va de 1 a 50');
  assert.equal((await editar(otro, { ...base, premio: 'Robado' })).status, 404, 'otro local no edita lo ajeno');
  assert.equal((await pool.query('SELECT premio FROM programas WHERE id = $1', [prog.id])).rows[0].premio, 'Dos panes gratis');

  const vista = await (await fetch(`${url}/panel/${n.slug}/ajustes?editar=${prog.id}`, { headers: { cookie: n.sesion } })).text();
  assert.match(vista, /Editar Panes/);
  assert.match(vista, /Programas de sellos/);
  assert.match(vista, /Tus datos/);
});

test('una llave revocada deja de entrar y un negocio suspendido tampoco', async () => {
  const n = await inscribir('Revocable', 'r@r.cl');
  const llave = await crearLlave(n);
  assert.equal((await enviar(llave, venta('r1'))).status, 201);
  await pool.query(`UPDATE negocios SET estado = 'suspendido' WHERE slug = $1`, [n.slug]);
  assert.equal((await enviar(llave, venta('r2'))).status, 403);
  await pool.query(`UPDATE negocios SET estado = 'activo' WHERE slug = $1`, [n.slug]);
  const { rows } = await pool.query(`SELECT c.id FROM conexiones c JOIN negocios n ON n.id = c.negocio_id WHERE n.slug = $1`, [n.slug]);
  await ajuste(n, 'conexion-revocar', { id: rows[0].id });
  assert.equal((await enviar(llave, venta('r3'))).status, 401);
});

test('el integrador crea negocios sin duplicar y solo toca los suyos', async () => {
  assert.equal((await integrador('negocios', 'mala', { externo_id: '1', nombre: 'X' })).status, 401);
  const cuerpo = { externo_id: 'tenant-1', nombre: 'Don Pedro', tipo_conexion: 'fudo' };
  const primera = await integrador('negocios', llaveIntegrador, cuerpo);
  assert.equal(primera.status, 201);
  const creado = await primera.json() as any;
  assert.ok(creado.llave.startsWith('fid_'));
  const segunda = await integrador('negocios', llaveIntegrador, cuerpo);
  assert.equal(segunda.status, 200);
  assert.equal(((await segunda.json()) as any).llave, undefined, 'no reexpone llaves');

  const otro = await integrador('negocios', llaveOtro, cuerpo);
  assert.equal(otro.status, 201, 'el mismo id externo convive entre integradores');
  assert.notEqual(((await otro.json()) as any).slug, creado.slug);

  assert.equal((await integrador('negocios/no-existe/acceso', llaveIntegrador)).status, 404);
  await integrador('negocios', llaveIntegrador, { externo_id: 'solo-mio', nombre: 'Solo Mío' });
  assert.equal((await integrador('negocios/solo-mio/acceso', llaveOtro)).status, 404, 'acceso ajeno');
  assert.equal((await integrador('negocios/solo-mio/llaves', llaveOtro)).status, 404, 'llave ajena');
});

test('el enlace de acceso abre solo su panel, sirve una vez y no es sesión', async () => {
  await integrador('negocios', llaveIntegrador, { externo_id: 'sso', nombre: 'Con Acceso' });
  await integrador('negocios', llaveIntegrador, { externo_id: 'sso2', nombre: 'Otro Acceso' });
  const { url: enlace } = await (await integrador('negocios/sso/acceso', llaveIntegrador)).json() as any;
  const token = new URL(enlace, url).searchParams.get('t')!;
  assert.equal((await fetch(`${url}/panel/otro-acceso/acceso?t=${encodeURIComponent(token)}`)).status, 401, 'otro negocio');
  const abrir = await fetch(`${url}/panel/con-acceso/acceso?t=${encodeURIComponent(token)}`, { redirect: 'manual' });
  assert.equal(abrir.status, 200);
  const sesion = abrir.headers.get('set-cookie')!.split(';')[0]!;
  assert.equal((await fetch(`${url}/panel/con-acceso`, { headers: { cookie: sesion } })).status, 200);
  assert.equal((await fetch(`${url}/panel/con-acceso/acceso?t=${encodeURIComponent(token)}`)).status, 401, 'sirve una sola vez');
  assert.equal((await fetch(`${url}/panel/con-acceso`, { headers: { cookie: `sesion=${token}` } })).status, 401, 'el enlace no es sesión');
  const { url: otro } = await (await integrador('negocios/sso/acceso', llaveIntegrador)).json() as any;
  await pool.query(`UPDATE enlaces_usuario SET vence_en = now() - interval '1 minute' WHERE tipo = 'acceso' AND usado_en IS NULL`);
  assert.equal((await fetch(new URL(otro, url).toString().replace(/^https?:\/\/[^/]+/, url))).status, 401, 'vencido');
});

test('la cajera que entra desde el sistema del local solo alcanza la caja', async () => {
  await integrador('negocios', llaveIntegrador, { externo_id: 'resto', nombre: 'Resto Caja' });
  const pedir = await integrador('negocios/resto/acceso', llaveIntegrador, { usuario: { externo_id: 'cam-1', nombre: 'Camila', rol: 'cajero' } });
  const token = new URL(((await pedir.json()) as any).url, url).searchParams.get('t')!;
  const abrir = await fetch(`${url}/panel/resto-caja/acceso?t=${encodeURIComponent(token)}`);
  assert.match(await abrir.text(), /Entras como cajero de Resto Caja/);
  const cookie = abrir.headers.get('set-cookie')!.split(';')[0]!;
  const panel = await fetch(`${url}/panel/resto-caja`, { headers: { cookie }, redirect: 'manual' });
  assert.equal(panel.status, 303);
  assert.equal(panel.headers.get('location'), '/panel/resto-caja/caja');
  assert.equal((await fetch(`${url}/panel/resto-caja/caja`, { headers: { cookie } })).status, 200);
  for (const ruta of ['ajustes', 'avisos', 'equipo', 'compras.csv']) {
    assert.equal((await fetch(`${url}/panel/resto-caja/${ruta}`, { headers: { cookie } })).status, 403, ruta);
  }
  const otraVez = await integrador('negocios/resto/acceso', llaveIntegrador, { usuario: { externo_id: 'cam-1', nombre: 'Camila', rol: 'cajero' } });
  assert.equal(otraVez.status, 200, 'la misma persona no se duplica');
  const { rows } = await pool.query(`SELECT COUNT(*)::int n FROM usuarios WHERE externo_id = 'cam-1'`);
  assert.equal(rows[0].n, 1);
});

test('un color malicioso no entra', async () => {
  const n = await inscribir('Color', 'c@c.cl');
  const r = await ajuste(n, 'marca', { nombre: 'Color', color: '#000;}</style><script>' });
  assert.equal(r.status, 400);
});

test('el acceso desde la caja explica por qué no sirve y, si ya entró, lo deja pasar', async () => {
  await integrador('negocios', llaveIntegrador, { externo_id: 'msj', nombre: 'Local Mensajes' });
  await integrador('negocios', llaveIntegrador, { externo_id: 'msj2', nombre: 'Otro Mensajes' });
  const pedir = async () => new URL(((await (await integrador('negocios/msj/acceso', llaveIntegrador, { usuario: { externo_id: 'c-9', nombre: 'Camila Rojas', rol: 'cajero' } })).json()) as any).url, url).searchParams.get('t')!;
  const t1 = await pedir();
  assert.match(await (await fetch(`${url}/panel/otro-mensajes/acceso?t=${encodeURIComponent(t1)}`)).text(), /Este acceso es de otro local/);
  const abrir = await fetch(`${url}/panel/local-mensajes/acceso?t=${encodeURIComponent(t1)}`);
  assert.match(await abrir.text(), /Hola, Camila/);
  const cookie = abrir.headers.get('set-cookie')!.split(';')[0]!;
  const recarga = await fetch(`${url}/panel/local-mensajes/acceso?t=${encodeURIComponent(t1)}`, { headers: { cookie }, redirect: 'manual' });
  assert.equal(recarga.status, 303, 'recargar ya adentro no muestra un error');
  assert.equal(recarga.headers.get('location'), '/panel/local-mensajes/caja');
  assert.match(await (await fetch(`${url}/panel/local-mensajes/acceso?t=${encodeURIComponent(t1)}`)).text(), /Este acceso ya se usó/);
  const t2 = await pedir();
  await pool.query(`UPDATE enlaces_usuario SET vence_en = now() - interval '1 minute' WHERE tipo = 'acceso' AND usado_en IS NULL`);
  assert.match(await (await fetch(`${url}/panel/local-mensajes/acceso?t=${encodeURIComponent(t2)}`)).text(), /Este acceso ya venció/);
});
