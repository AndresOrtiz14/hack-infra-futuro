import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://fidelizacion:local@localhost:55440/fidelizacion_test';
process.env.SESSION_SECRET = 'z'.repeat(40);
process.env.NODE_ENV = 'test';

const { poolPropietario: pool } = await import('../src/db.js');
const { migrar } = await import('../src/migrar.js');
const { crearApp } = await import('../src/app.js');
const { vencerTodo } = await import('../src/motor.js');
const { hashClave, hashLlave } = await import('../src/seguridad.js');

let servidor: Server;
let url: string;
const llave = 'llave-nucleo';
const json = { 'content-type': 'application/json', 'x-api-key': llave };
const form = { 'content-type': 'application/x-www-form-urlencoded' };
let negocioId: string;
let programaId: string;
let telefono = 910000000;

const dias = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const post = (ruta: string, cuerpo: object) => fetch(`${url}${ruta}`, { method: 'POST', headers: json, body: JSON.stringify(cuerpo) });
const buscar = async (query: string) => fetch(`${url}/v1/clientes?${query}`, { headers: json });
const venta = (id: string, codigo: string | undefined, fecha = dias(0), items?: object[]) => ({
  externo_id: id, fecha, total: 1000, codigo_cliente: codigo,
  items: items ?? [{ nombre: 'Latte', categoria: 'Cafetería', cantidad: 1, precio_unitario: 1000, total: 1000 }],
});
const saldo = async (id: string) => (await pool.query('SELECT COALESCE(SUM(delta),0)::int s FROM movimientos_sellos WHERE cliente_id=$1', [id])).rows[0].s;

async function nuevoCliente(aceptar = true) {
  telefono += 1;
  const numero = `+56${telefono}`;
  const r = await post('/v1/clientes', { nombre: 'Ana', telefono: numero, correo: 'ana@correo.cl' });
  assert.equal(r.status, 201);
  const { rows } = await pool.query('SELECT * FROM clientes WHERE negocio_id = $1 AND telefono = $2', [negocioId, numero]);
  const cliente = rows[0];
  if (aceptar) await aceptarTarjeta(cliente.token_wallet);
  return cliente;
}
const aceptarTarjeta = (token: string, extra: Record<string, string> = {}) =>
  fetch(`${url}/tarjeta/${token}/aceptar`, { method: 'POST', redirect: 'manual', headers: form, body: new URLSearchParams({ acepta: 'si', ...extra }) });

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar();
  const { rows } = await pool.query(`INSERT INTO negocios (slug, nombre, clave_panel) VALUES ('nucleo','Núcleo',$1) RETURNING id`, [hashClave('clave-panel')]);
  negocioId = rows[0].id;
  await pool.query(`INSERT INTO usuarios (negocio_id, nombre, correo, rol, clave_hash) VALUES ($1,'Duena','duena@nucleo.cl','dueno',$2)`, [negocioId, hashClave('clave-panel-1')]);
  await pool.query(`INSERT INTO conexiones (negocio_id, tipo, nombre, llave_hash) VALUES ($1,'generica','g',$2)`, [negocioId, hashLlave(llave)]);
  const programa = await pool.query(
    `INSERT INTO programas (negocio_id, nombre, premio, meta, modo, sellos_iniciales) VALUES ($1,'Cafés','Café gratis',4,'por_compra',2) RETURNING id`,
    [negocioId],
  );
  programaId = programa.rows[0].id;
  await new Promise<void>((listo) => { servidor = crearApp().listen(0, () => listo()); });
  url = `http://localhost:${(servidor.address() as any).port}`;
});
after(async () => { servidor.close(); await pool.end(); });

test('la caja inscribe con nombre, número y correo, sin repetir el número', async () => {
  const datos = { nombre: 'Luis', telefono: '+56 9 8888 7777', correo: 'luis@correo.cl' };
  const primera = await post('/v1/clientes', datos);
  assert.equal(primera.status, 201);
  const { id_tarjeta: id } = await primera.json() as any;
  assert.match(id, /^\d{6}$/);
  const segunda = await post('/v1/clientes', datos);
  assert.equal(segunda.status, 409);
  assert.equal(((await segunda.json()) as any).id_tarjeta, id);
  assert.equal((await post('/v1/clientes', { ...datos, telefono: '123' })).status, 400);
  assert.equal((await post('/v1/clientes', { ...datos, telefono: '+56977776666', correo: 'malo' })).status, 400);
});

test('se busca por ID o por número y aparece el nombre, sin exponer la clave', async () => {
  const c = await nuevoCliente();
  for (const query of [`id=${c.codigo}`, `telefono=${encodeURIComponent(c.telefono)}`]) {
    const r = await buscar(query);
    assert.equal(r.status, 200);
    assert.equal(((await r.json()) as any).nombre, 'Ana');
  }
  assert.equal((await buscar('id=000000')).status, 404);
  assert.equal((await buscar('')).status, 404);
});

test('sin aceptar no hay tarjeta; al aceptar llegan los sellos regalados una sola vez', async () => {
  const c = await nuevoCliente(false);
  assert.match(await (await fetch(`${url}/tarjeta/${c.token_wallet}`)).text(), /Acepto que/);
  assert.equal(await saldo(c.id), 0);
  const sinMarcar = await fetch(`${url}/tarjeta/${c.token_wallet}/aceptar`, { method: 'POST', headers: form, body: '' });
  assert.equal(sinMarcar.status, 400);
  await aceptarTarjeta(c.token_wallet, { cumple_dia: '14', cumple_mes: '3' });
  await aceptarTarjeta(c.token_wallet);
  assert.equal(await saldo(c.id), 2);
  const { rows } = await pool.query('SELECT cumple_dia, cumple_mes, acepto_marketing_en FROM clientes WHERE id = $1', [c.id]);
  assert.deepEqual([rows[0].cumple_dia, rows[0].cumple_mes, rows[0].acepto_marketing_en], [14, 3, null]);
  assert.match(await (await fetch(`${url}/tarjeta/${c.token_wallet}`)).text(), new RegExp(`ID ${c.codigo}`));
});

test('quien no aceptó acumula, pero no aparece en los datos del dueño', async () => {
  const c = await nuevoCliente(false);
  await post('/v1/ventas', venta('p1', c.codigo));
  assert.equal(await saldo(c.id), 1);
  const entrar = await fetch(`${url}/entrar`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ correo: 'duena@nucleo.cl', clave: 'clave-panel-1' }) });
  const cookie = entrar.headers.get('set-cookie')!.split(';')[0]!;
  assert.equal((await fetch(`${url}/panel/nucleo/clientes/${c.id}`, { headers: { cookie } })).status, 404);
  const csv = await (await fetch(`${url}/panel/nucleo/compras.csv`, { headers: { cookie } })).text();
  assert.ok(!csv.includes(c.telefono));
});

test('el producto regalado no suma, lo pagado aparte sí', async () => {
  const c = await nuevoCliente();
  const gratis = { nombre: 'Café gratis', categoria: 'Cafetería', cantidad: 1, precio_unitario: 0, total: 0 };
  await post('/v1/ventas', venta('g1', c.codigo, dias(0), [gratis]));
  assert.equal(await saldo(c.id), 2);
  await post('/v1/ventas', venta('g2', c.codigo, dias(0), [gratis, { nombre: 'Pan', categoria: 'Panadería', cantidad: 1, precio_unitario: 900, total: 900 }]));
  assert.equal(await saldo(c.id), 3);
});

test('el canje exige la clave de la tarjeta y se hace una sola vez', async () => {
  const c = await nuevoCliente();
  await post('/v1/ventas', venta('k1', c.codigo));
  await post('/v1/ventas', venta('k2', c.codigo));
  const { rows } = await pool.query('SELECT id, clave FROM premios WHERE cliente_id = $1', [c.id]);
  assert.equal(rows.length, 1);
  const { id, clave } = rows[0];
  const respuesta = await (await buscar(`id=${c.codigo}`)).text();
  assert.ok(!respuesta.includes('"clave"'), 'la API no entrega la clave');
  const mala = clave === '1111' ? '2222' : '1111';
  assert.equal((await post(`/v1/premios/${id}/canje`, { clave: mala })).status, 409);
  const canjes = await Promise.all([1, 2].map(() => post(`/v1/premios/${id}/canje`, { clave })));
  assert.deepEqual(canjes.map((r) => r.status).sort(), [200, 409]);
});

test('un premio vencido no se canjea', async () => {
  const c = await nuevoCliente();
  await post('/v1/ventas', venta('v1', c.codigo));
  await post('/v1/ventas', venta('v2', c.codigo));
  await pool.query(`UPDATE premios SET vence_en = now() - interval '1 day' WHERE cliente_id = $1`, [c.id]);
  const { rows } = await pool.query('SELECT id, clave FROM premios WHERE cliente_id = $1', [c.id]);
  assert.equal((await post(`/v1/premios/${rows[0].id}/canje`, { clave: rows[0].clave })).status, 409);
  assert.ok((await vencerTodo()).includes(c.id));
  assert.equal((await pool.query('SELECT estado FROM premios WHERE id = $1', [rows[0].id])).rows[0].estado, 'vencido');
});

test('cada compra renueva el plazo; sin compras los sellos vencen', async () => {
  const c = await nuevoCliente();
  const inicial = `UPDATE movimientos_sellos SET creado_en = $2 WHERE cliente_id = $1 AND motivo = 'inicial'`;
  await pool.query(inicial, [c.id, dias(-400)]);
  await post('/v1/ventas', venta('r1', c.codigo, dias(-100)));
  assert.equal(await saldo(c.id), 1, 'la compra llegó después del plazo: vencen los 2 y suma 1');
  await post('/v1/ventas', venta('r2', c.codigo, dias(-5)));
  assert.equal(await saldo(c.id), 2, 'dentro del plazo se conservan');
  assert.deepEqual(await vencerTodo(new Date(dias(100))).then((ids) => ids.includes(c.id)), false, 'a 105 días de la última compra siguen vivos');
  assert.equal(await saldo(c.id), 2);
  assert.ok((await vencerTodo(new Date(dias(200)))).includes(c.id));
  assert.equal(await saldo(c.id), 0);
  await vencerTodo(new Date(dias(200)));
  const { rows } = await pool.query(`SELECT COUNT(*)::int n FROM movimientos_sellos WHERE cliente_id = $1 AND programa_id = $2 AND motivo = 'vencimiento'`, [c.id, programaId]);
  assert.equal(rows[0].n, 2, 'no vence dos veces lo mismo');
});

test('reenviar el correo permite corregirlo', async () => {
  const c = await nuevoCliente(false);
  const r = await post(`/v1/clientes/${c.codigo}/reenviar`, { correo: 'nuevo@correo.cl' });
  assert.equal(r.status, 200);
  assert.equal((await pool.query('SELECT correo FROM clientes WHERE id = $1', [c.id])).rows[0].correo, 'nuevo@correo.cl');
  assert.equal((await post(`/v1/clientes/000000/reenviar`, {})).status, 404);
});
