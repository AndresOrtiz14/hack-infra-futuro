import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://fidelizacion:local@localhost:55440/fidelizacion_test';
process.env.SESSION_SECRET = 'w'.repeat(40);

const { comoNegocio, enTransaccion, pool, poolPropietario: dueno } = await import('../src/db.js');
const { migrar } = await import('../src/migrar.js');

const TABLAS = ['clientes', 'programas', 'compras', 'compra_items', 'premios', 'movimientos_sellos', 'conexiones', 'apple_registros'];
interface Datos { negocio: string; cliente: string; programa: string; compra: string; premio: string }
let a: Datos;
let b: Datos;

async function sembrar(n: string): Promise<Datos> {
  const uno = async (sql: string, v: unknown[]) => (await dueno.query(sql, v)).rows[0].id as string;
  const negocio = await uno(`INSERT INTO negocios (slug, nombre, clave_panel) VALUES ($1,$1,'x') RETURNING id`, [n]);
  const conexion = await uno(`INSERT INTO conexiones (negocio_id, tipo, nombre, llave_hash) VALUES ($1,'generica','g',$2) RETURNING id`, [negocio, `h-${n}`]);
  const cliente = await uno(`INSERT INTO clientes (negocio_id, telefono, correo, nombre, codigo, token_wallet) VALUES ($1,'+56911111111','a@b.cl','Ana','123456',$2) RETURNING id`, [negocio, `t-${n}`]);
  const programa = await uno(`INSERT INTO programas (negocio_id, nombre, premio, meta, modo) VALUES ($1,'P','X',5,'por_compra') RETURNING id`, [negocio]);
  const compra = await uno(`INSERT INTO compras (negocio_id, conexion_id, cliente_id, externo_id, fecha, total, canal, medio_pago, local, original) VALUES ($1,$2,$3,'v1',now(),100,'c','m','l','{}') RETURNING id`, [negocio, conexion, cliente]);
  await dueno.query(`INSERT INTO compra_items (compra_id, nombre, categoria, cantidad, precio_unitario, total) VALUES ($1,'x','c',1,100,100)`, [compra]);
  const premio = await uno(`INSERT INTO premios (cliente_id, programa_id, vence_en, clave) VALUES ($1,$2,now()+interval '1 day','1234') RETURNING id`, [cliente, programa]);
  await dueno.query(`INSERT INTO movimientos_sellos (cliente_id, programa_id, delta, motivo) VALUES ($1,$2,1,'inicial')`, [cliente, programa]);
  await dueno.query(`INSERT INTO apple_registros (dispositivo, serial, push_token) VALUES ($1,$2,'p')`, [`d-${n}`, cliente]);
  return { negocio, cliente, programa, compra, premio };
}

before(async () => {
  await dueno.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar();
  a = await sembrar('a');
  b = await sembrar('b');
});
after(async () => { await pool.end(); });

const denegado = async (promesa: Promise<unknown>, mensaje: string) =>
  assert.rejects(promesa, (error: any) => error.code === '42501', mensaje);

test('una consulta sin negocio se rechaza', async () => {
  assert.throws(() => pool.query('SELECT * FROM clientes'), /sin negocio/);
  await assert.rejects(enTransaccion(async () => 1), /sin negocio/);
});

test('aun sin filtrar, cada tabla entrega solo lo propio', async () => {
  for (const tabla of TABLAS) {
    const { rows } = await comoNegocio(a.negocio, () => pool.query(`SELECT count(*)::int n FROM ${tabla}`));
    assert.equal(rows[0].n, 1, tabla);
  }
  const { rows } = await comoNegocio(a.negocio, () => pool.query('SELECT id FROM negocios'));
  assert.deepEqual(rows.map((r) => r.id), [a.negocio]);
});

test('no se puede leer una fila ajena pidiéndola por su id', async () => {
  const { rows } = await comoNegocio(a.negocio, () => pool.query('SELECT * FROM clientes WHERE id = $1', [b.cliente]));
  assert.equal(rows.length, 0);
});

test('no se puede modificar ni escribir en otro negocio', async () => {
  const cambio = await comoNegocio(a.negocio, () => pool.query(`UPDATE clientes SET nombre = 'hackeado' WHERE id = $1`, [b.cliente]));
  assert.equal(cambio.rowCount, 0);
  const premio = await comoNegocio(a.negocio, () => pool.query(`UPDATE premios SET estado = 'canjeado' WHERE id = $1`, [b.premio]));
  assert.equal(premio.rowCount, 0);
  await denegado(comoNegocio(a.negocio, () => pool.query(
    `INSERT INTO clientes (negocio_id, telefono, correo, nombre, codigo, token_wallet) VALUES ($1,'+56922222222','x@y.cl','X','999999','t-x')`, [b.negocio])), 'cliente en otro negocio');
  await denegado(comoNegocio(a.negocio, () => pool.query(
    `INSERT INTO movimientos_sellos (cliente_id, programa_id, delta, motivo) VALUES ($1,$2,5,'compra')`, [b.cliente, b.programa])), 'sellos a cliente ajeno');
  await denegado(comoNegocio(a.negocio, () => pool.query(
    `INSERT INTO movimientos_sellos (cliente_id, programa_id, delta, motivo) VALUES ($1,$2,5,'compra')`, [a.cliente, b.programa])), 'programa ajeno');
  await denegado(comoNegocio(a.negocio, () => pool.query(`UPDATE clientes SET negocio_id = $1 WHERE id = $2`, [b.negocio, a.cliente])), 'mover cliente a otro negocio');
  const { rows } = await dueno.query('SELECT nombre FROM clientes WHERE id = $1', [b.cliente]);
  assert.equal(rows[0].nombre, 'Ana');
});

test('un negocio no alcanza las tablas de la plataforma ni borra', async () => {
  await denegado(comoNegocio(a.negocio, () => pool.query('SELECT * FROM integradores')), 'integradores');
  await denegado(comoNegocio(a.negocio, () => pool.query('SELECT * FROM migraciones')), 'migraciones');
  await denegado(comoNegocio(a.negocio, () => pool.query('DELETE FROM clientes')), 'borrar clientes');
  await denegado(comoNegocio(a.negocio, () => pool.query('INSERT INTO negocios (slug, nombre, clave_panel) VALUES ($1,$1,$1)', ['z'])), 'crear negocio');
});

test('el rol y el negocio no se filtran a la siguiente consulta', async () => {
  await comoNegocio(a.negocio, () => pool.query('SELECT 1'));
  await assert.rejects(comoNegocio(a.negocio, () => pool.query('SELECT * FROM no_existe')));
  for (let i = 0; i < 25; i++) {
    const { rows } = await dueno.query(`SELECT current_user AS u, current_setting('app.negocio_id', true) AS n`);
    assert.notEqual(rows[0].u, 'fidelizacion_negocio');
    assert.ok(!rows[0].n, 'la conexión vuelve limpia');
  }
});

test('negocios en paralelo nunca se cruzan', async () => {
  const tareas = Array.from({ length: 60 }, (_, i) => {
    const propio = i % 2 ? a : b;
    return comoNegocio(propio.negocio, async () => {
      await new Promise((listo) => setTimeout(listo, i % 7));
      const { rows } = await pool.query('SELECT id FROM clientes');
      assert.deepEqual(rows.map((r) => r.id), [propio.cliente]);
    });
  });
  await Promise.all(tareas);
});

test('sin negocio activo, el rol no ve nada', async () => {
  const tx = await dueno.connect();
  try {
    await tx.query('BEGIN; SET LOCAL ROLE fidelizacion_negocio');
    for (const tabla of [...TABLAS, 'negocios']) {
      const { rows } = await tx.query(`SELECT count(*)::int n FROM ${tabla}`);
      assert.equal(rows[0].n, 0, tabla);
    }
  } finally {
    await tx.query('ROLLBACK');
    tx.release();
  }
});
