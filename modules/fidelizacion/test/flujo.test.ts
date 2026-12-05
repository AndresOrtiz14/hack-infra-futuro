import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://fidelizacion:local@localhost:55440/fidelizacion_test';
process.env.SESSION_SECRET = 'x'.repeat(40);

const { poolPropietario: pool } = await import('../src/db.js');
const { migrar } = await import('../src/migrar.js');
const { crearApp } = await import('../src/app.js');
const { desdeFudo, desdeToteat } = await import('../src/adaptadores.js');
const { sellosGanados } = await import('../src/motor.js');
const { hashClave, hashLlave } = await import('../src/seguridad.js');

let servidor: Server;
let url: string;
const llave = 'llave-de-prueba';
let negocioId: string;

const venta = (id: string, extra: object = {}) => ({
  externo_id: id, fecha: '2026-11-10T12:00:00Z', total: 3000, canal: 'salon', medio_pago: 'débito', local: 'Centro',
  items: [{ nombre: 'Latte', categoria: 'Cafetería', cantidad: 1, precio_unitario: 3000, total: 3000 }], ...extra,
});
const enviar = (cuerpo: object) => fetch(`${url}/v1/ventas`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': llave }, body: JSON.stringify(cuerpo) });
const registrar = (telefono: string, nombre = 'Ana') => fetch(`${url}/v1/clientes`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': llave },
  body: JSON.stringify({ nombre, telefono, correo: 'a@b.cl' }),
});
async function cliente(telefono: string) {
  await pool.query('UPDATE clientes SET acepto_datos_en = COALESCE(acepto_datos_en, now()) WHERE telefono = $1', [telefono]);
  return (await pool.query('SELECT * FROM clientes WHERE telefono = $1', [telefono])).rows[0];
}
const saldo = async (id: string) => (await pool.query(`SELECT COALESCE(SUM(delta),0)::int s FROM movimientos_sellos WHERE cliente_id=$1`, [id])).rows[0].s;
const premios = async (id: string, estado = 'disponible') => (await pool.query('SELECT id FROM premios WHERE cliente_id=$1 AND estado=$2', [id, estado])).rows;

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar();
  const { rows } = await pool.query(`INSERT INTO negocios (slug, nombre, clave_panel) VALUES ('prueba','Prueba',$1) RETURNING id`, [hashClave('clave-panel')]);
  negocioId = rows[0].id;
  await pool.query(`INSERT INTO usuarios (negocio_id, nombre, correo, rol, clave_hash) VALUES ($1,'Duena','duena@prueba.cl','dueno',$2)`, [negocioId, hashClave('clave-panel-1')]);
  await pool.query(`INSERT INTO conexiones (negocio_id, tipo, nombre, llave_hash) VALUES ($1,'generica','g',$2)`, [negocioId, hashLlave(llave)]);
  await pool.query(`INSERT INTO programas (negocio_id, nombre, premio, meta, modo, categoria) VALUES ($1,'Cafés','Café',3,'por_unidad','Cafetería')`, [negocioId]);
  await new Promise<void>((listo) => { servidor = crearApp().listen(0, () => listo()); });
  url = `http://localhost:${(servidor.address() as any).port}`;
});
after(async () => { servidor.close(); await pool.end(); });

test('una llave falsa no entra', async () => {
  const r = await fetch(`${url}/v1/ventas`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'mala' }, body: '{}' });
  assert.equal(r.status, 401);
});

test('sellos por categoría, canal y monto', () => {
  const base = { id: 'p', meta: 5, modo: 'por_unidad' as const, categoria: 'Cafetería', canal: null, monto_minimo: 0 };
  const items = [{ nombre: 'L', categoria: 'cafetería', cantidad: 2, precio_unitario: 1, total: 2 }, { nombre: 'S', categoria: 'Cocina', cantidad: 9, precio_unitario: 1, total: 9 }];
  assert.equal(sellosGanados(base, { canal: 'x', items }), 2);
  assert.equal(sellosGanados({ ...base, canal: 'delivery' }, { canal: 'salon', items }), 0);
  assert.equal(sellosGanados({ ...base, modo: 'por_compra', monto_minimo: 3 }, { canal: 'x', items }), 0);
});

test('la venta suma una vez, entrega premio y se puede anular', async () => {
  await registrar('+56922222222');
  const c = await cliente('+56922222222');
  for (const id of ['a1', 'a2']) assert.equal((await enviar(venta(id, { codigo_cliente: c.codigo }))).status, 201);
  await enviar(venta('a2', { codigo_cliente: c.codigo }));
  assert.equal(await saldo(c.id), 2, 'reenviar no suma');
  await enviar(venta('a3', { codigo_cliente: c.codigo }));
  assert.equal((await premios(c.id)).length, 1);
  assert.equal(await saldo(c.id), 0);
  await enviar(venta('a3', { codigo_cliente: c.codigo, anulada: true }));
  await enviar(venta('a3', { codigo_cliente: c.codigo, anulada: true }));
  assert.equal((await premios(c.id)).length, 0, 'anular retira el premio sin canjear');
  assert.equal(await saldo(c.id), 2);
});

test('ventas simultáneas del mismo cliente no pierden sellos ni duplican', async () => {
  await registrar('+56933333333');
  const c = await cliente('+56933333333');
  const ids = Array.from({ length: 9 }, (_, i) => `c${i}`);
  await Promise.all([...ids, ...ids].map((id) => enviar(venta(id, { codigo_cliente: c.codigo }))));
  assert.equal((await premios(c.id)).length, 3);
  assert.equal(await saldo(c.id), 0);
});

test('la venta sin cliente se liga después y el premio se canjea una sola vez', async () => {
  await registrar('+56944444444');
  const c = await cliente('+56944444444');
  await enviar(venta('v0', { items: [{ nombre: 'Latte', categoria: 'Cafetería', cantidad: 3, precio_unitario: 1000, total: 3000 }] }));
  const compra = (await pool.query(`SELECT id FROM compras WHERE externo_id='v0'`)).rows[0].id;
  const entrar = await fetch(`${url}/entrar`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ correo: 'duena@prueba.cl', clave: 'clave-panel-1' }) });
  const sesion = entrar.headers.get('set-cookie')!.split(';')[0]!;
  const post = (ruta: string, datos: Record<string, string>) => fetch(`${url}/panel/prueba/caja/${ruta}`, { method: 'POST', headers: { cookie: sesion, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(datos) });
  assert.equal((await post('vincular', { codigo: c.codigo, compra })).status, 200);
  assert.equal((await post('vincular', { codigo: c.codigo, compra })).status, 409);
  const [premio] = await premios(c.id);
  const { rows: [{ clave }] } = await pool.query('SELECT clave FROM premios WHERE id = $1', [premio.id]);
  const canjes = await Promise.all([1, 2, 3].map(() => post('canjear', { codigo: c.codigo, premio: premio.id, clave })));
  assert.deepEqual(canjes.map((r) => r.status).sort(), [200, 409, 409]);
  assert.equal((await fetch(`${url}/panel/prueba`)).status, 401);
  const panel = await fetch(`${url}/panel/prueba`, { headers: { cookie: sesion } });
  assert.match(await panel.text(), /clientes fieles/);
});

test('la caja suma sellos a mano: a nombre de quien lo hace, con tope y sin repetirse al recargar', async () => {
  await registrar('+56966666666');
  const c = await cliente('+56966666666');
  const programa = (await pool.query(`SELECT id FROM programas WHERE negocio_id = $1`, [negocioId])).rows[0].id;
  const entrar = await fetch(`${url}/entrar`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ correo: 'duena@prueba.cl', clave: 'clave-panel-1' }) });
  const sesion = entrar.headers.get('set-cookie')!.split(';')[0]!;
  const post = (datos: Record<string, string>) => fetch(`${url}/panel/prueba/caja/sellos`, { method: 'POST', redirect: 'manual', headers: { cookie: sesion, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(datos) });

  const dos = await post({ codigo: c.codigo, programa, cantidad: '2' });
  assert.equal(dos.status, 303, 'vuelve por GET: recargar no suma de nuevo');
  assert.match(dos.headers.get('location')!, /listo=sellos&n=2$/);
  assert.equal(await saldo(c.id), 2);
  const { rows: [mov] } = await pool.query(`SELECT m.motivo, u.correo FROM movimientos_sellos m JOIN usuarios u ON u.id = m.usuario_id WHERE m.cliente_id = $1`, [c.id]);
  assert.deepEqual(mov, { motivo: 'manual', correo: 'duena@prueba.cl' });

  const uno = await post({ codigo: c.codigo, programa, cantidad: '1' });
  assert.match(uno.headers.get('location')!, /premio=1/, 'al completar la meta avisa que salió el premio');
  assert.equal((await premios(c.id)).length, 1);
  assert.equal(await saldo(c.id), 0);
  assert.equal((await pool.query(`SELECT COUNT(*)::int n FROM avisos WHERE cliente_id = $1 AND tipo = 'premio'`, [c.id])).rows[0].n, 1, 'avisa el premio como una compra');

  assert.equal((await post({ codigo: c.codigo, programa, cantidad: '9' })).status, 409, 'máximo 5 a la vez');
  assert.equal((await post({ codigo: c.codigo, programa, cantidad: '0' })).status, 409);
  assert.equal((await post({ codigo: '000000', programa, cantidad: '1' })).status, 409);
  assert.equal((await post({ codigo: c.codigo, programa: 'no-es-uuid', cantidad: '1' })).status, 409);
  await registrar('+56977777777', 'Sin Activar');
  const nuevo = (await pool.query(`SELECT codigo FROM clientes WHERE telefono = '+56977777777'`)).rows[0];
  const sinActivar = await post({ codigo: nuevo.codigo, programa, cantidad: '1' });
  assert.equal(sinActivar.status, 409);
  assert.match(await sinActivar.text(), /Todavía no activa su tarjeta/);

  const [premio] = await premios(c.id);
  const { rows: [{ clave }] } = await pool.query('SELECT clave FROM premios WHERE id = $1', [premio.id]);
  const canje = await fetch(`${url}/panel/prueba/caja/canjear`, { method: 'POST', redirect: 'manual', headers: { cookie: sesion, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ codigo: c.codigo, premio: premio.id, clave }) });
  assert.equal(canje.status, 303);
  assert.equal((await pool.query(`SELECT u.correo FROM premios r JOIN usuarios u ON u.id = r.canjeado_por WHERE r.id = $1`, [premio.id])).rows[0].correo, 'duena@prueba.cl');

  const caja = await (await fetch(`${url}/panel/prueba/caja?codigo=${c.codigo}&listo=sellos&n=2`, { headers: { cookie: sesion } })).text();
  assert.match(caja, /Sumaste 2 sellos/);
  assert.match(caja, /Hoy en el local/);
  assert.match(caja, /\+2 sellos/);
  assert.match(caja, /por Duena/);
  assert.match(caja, /Canjeó su premio/);
});

test('avisos: la semana programa ofertas desde hoy, y lo que ya pasó no se quita', async () => {
  const entrar = await fetch(`${url}/entrar`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ correo: 'duena@prueba.cl', clave: 'clave-panel-1' }) });
  const sesion = entrar.headers.get('set-cookie')!.split(';')[0]!;
  const post = (ruta: string, datos: Record<string, string>) => fetch(`${url}/panel/prueba/avisos/${ruta}`, { method: 'POST', redirect: 'manual', headers: { cookie: sesion, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(datos) });
  const { rows: [{ hoy, manana, ayer, lejos }] } = await pool.query(`SELECT to_char(d, 'YYYY-MM-DD') hoy, to_char(d + 1, 'YYYY-MM-DD') manana, to_char(d - 1, 'YYYY-MM-DD') ayer, to_char(d + 200, 'YYYY-MM-DD') lejos
    FROM (SELECT (now() AT TIME ZONE 'America/Santiago')::date d) x`);

  const ok = await post('oferta', { titulo: 'Mañana 2x1 en medialunas', para: 'todos', fecha: manana, semana: '0' });
  assert.equal(ok.status, 303);
  assert.match(ok.headers.get('location')!, /listo=oferta/);
  assert.equal((await post('oferta', { titulo: 'Ayer no', para: 'todos', fecha: ayer })).status, 400, 'no se programa hacia atrás');
  assert.equal((await post('oferta', { titulo: 'Muy lejos', para: 'todos', fecha: lejos })).status, 400);
  assert.equal((await post('oferta', { titulo: '', para: 'todos', fecha: hoy })).status, 400);

  const semanaDeManana = Number((await pool.query(`SELECT (date_trunc('week', $1::date) - date_trunc('week', $2::date))::text AS d`, [manana, hoy])).rows[0].d.startsWith('7') ? 1 : 0);
  const vista = await (await fetch(`${url}/panel/prueba/avisos?semana=${semanaDeManana}`, { headers: { cookie: sesion } })).text();
  assert.match(vista, /Mañana 2x1 en medialunas/);
  assert.match(vista, /Reglas, ubicación y últimos avisos/, 'las reglas de siempre siguen en la pantalla');

  const { rows: [futura] } = await pool.query(`SELECT id FROM ofertas WHERE titulo = 'Mañana 2x1 en medialunas'`);
  assert.equal((await post(`oferta/${futura.id}/quitar`, { semana: '0' })).status, 303);
  assert.equal((await pool.query('SELECT activa FROM ofertas WHERE id = $1', [futura.id])).rows[0].activa, false);
  const { rows: [vieja] } = await pool.query(`INSERT INTO ofertas (negocio_id, fecha, titulo) VALUES ($1, $2, 'La de ayer') RETURNING id`, [negocioId, ayer]);
  assert.equal((await post(`oferta/${vieja.id}/quitar`, {})).status, 404, 'lo que ya pasó queda');
  assert.equal((await post('oferta/no-es-uuid/quitar', {})).status, 404);
});

test('el nombre del cliente se escapa en el panel', async () => {
  await registrar('+56955555555', '<script>x</script>');
  const c = await cliente('+56955555555');
  const r = await fetch(`${url}/tarjeta/${c.token_wallet}`);
  assert.ok(!(await r.text()).includes('<script>x'));
});

test('adaptador Fudo resuelve las referencias y omite lo cancelado', () => {
  const ref = (type: string, id: string) => ({ data: { type, id } });
  const v = desdeFudo(
    { id: '9', type: 'Sale', attributes: { saleState: 'CLOSED', saleType: 'DELIVERY', closedAt: '2026-11-10T12:00:00Z', total: 5000 }, relationships: { items: { data: [{ type: 'Item', id: '1' }, { type: 'Item', id: '2' }] }, payments: { data: [{ type: 'Payment', id: '1' }] } } },
    [
      { id: '1', type: 'Item', attributes: { quantity: 2, price: 2500 }, relationships: { product: ref('Product', '7') } },
      { id: '2', type: 'Item', attributes: { quantity: 1, price: 900, canceled: true } },
      { id: '7', type: 'Product', attributes: { name: 'Pizza' }, relationships: { productCategory: ref('ProductCategory', '3') } },
      { id: '3', type: 'ProductCategory', attributes: { name: 'Pizzas' } },
      { id: '1', type: 'Payment', attributes: { amount: 5000 }, relationships: { paymentMethod: ref('PaymentMethod', '4') } },
      { id: '4', type: 'PaymentMethod', attributes: { name: 'Débito' } },
    ],
  )!;
  assert.equal(v.canal, 'delivery');
  assert.equal(v.medio_pago, 'Débito');
  assert.deepEqual(v.items.map((i) => [i.nombre, i.categoria, i.total]), [['Pizza', 'Pizzas', 5000]]);
});

test('adaptador Toteat agrupa los pagos de una orden', () => {
  const productos = [{ id: 1, name: 'Té', hierarchyName: 'Bebidas', quantity: 1, netPrice: 4000 }];
  const [v, ...resto] = desdeToteat([
    { orderId: 5, paymentId: 1, dateClosed: '2026-11-10T12:00:00Z', total: 1000, products: productos, paymentForms: [{ name: 'Efectivo' }] },
    { orderId: 5, paymentId: 2, dateClosed: '2026-11-10T12:00:00Z', total: 3000, products: productos, paymentForms: [{ name: 'Crédito' }] },
  ]);
  assert.equal(resto.length, 0);
  assert.equal(v!.total, 4000);
  assert.equal(v!.items.length, 1);
  assert.equal(v!.medio_pago, 'Efectivo + Crédito');
});

test('genera un pkpass firmado y un enlace de Google con certificados de prueba', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wallet-'));
  const p = (n: string) => join(dir, n);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', p('k.pem'), '-out', p('c.pem'), '-days', '1', '-subj', '/CN=prueba'], { stdio: 'ignore' });
  writeFileSync(p('g.json'), JSON.stringify({ client_email: 'x@y.iam', private_key: readFileSync(p('k.pem'), 'utf8') }));
  Object.assign(process.env, { APPLE_PASS_TYPE_ID: 'pass.cl.prueba', APPLE_TEAM_ID: 'ABCDE12345', APPLE_CERT_PATH: p('c.pem'), APPLE_KEY_PATH: p('k.pem'), APPLE_WWDR_PATH: p('c.pem'), GOOGLE_ISSUER_ID: '123', GOOGLE_SERVICE_ACCOUNT_PATH: p('g.json'), BASE_URL: 'https://ejemplo.test' });
  const c = await cliente('+56922222222');
  const pase = await fetch(`${url}/tarjeta/${c.token_wallet}/apple.pkpass`);
  assert.equal(pase.status, 200);
  const zip = Buffer.from(await pase.arrayBuffer());
  writeFileSync(p('t.pkpass'), zip);
  const lista = execFileSync('unzip', ['-Z1', p('t.pkpass')], { encoding: 'utf8' });
  for (const archivo of ['pass.json', 'manifest.json', 'signature']) assert.ok(lista.includes(archivo), archivo);
  const google = await fetch(`${url}/tarjeta/${c.token_wallet}/google`, { redirect: 'manual' });
  const jwt = google.headers.get('location')!.split('/save/')[1]!;
  const cuerpo = JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString());
  assert.equal(cuerpo.payload.loyaltyObjects[0].barcode.value, c.codigo);
  for (const k of ['APPLE_PASS_TYPE_ID', 'GOOGLE_ISSUER_ID', 'BASE_URL']) delete process.env[k];
});
