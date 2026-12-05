// Una prueba por cada hallazgo de la revisión adversaria del 14-11.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://fidelizacion:local@localhost:55440/fidelizacion_test';
process.env.SESSION_SECRET = 'r'.repeat(40);
process.env.NODE_ENV = 'test';

const { comoNegocio, poolPropietario: db } = await import('../src/db.js');
const { migrar } = await import('../src/migrar.js');
const { crearApp } = await import('../src/app.js');
const { registrarVenta, vencerTodo } = await import('../src/motor.js');
const { configurarEntrega, despachar } = await import('../src/avisos.js');
const { procesoMatinal, procesoNocturno, unaVezAlDia } = await import('../src/procesos.js');
const { tarjetaPorId } = await import('../src/wallet/tarjeta.js');
const { hashLlave } = await import('../src/seguridad.js');

let servidor: Server;
let url: string;
const llave = 'llave-revision';
let negocio: { id: string; nombre: string; zona_horaria: string; regalo_cumple: string | null };
let conexion: { id: string; negocio_id: string; tipo: string };
let programa: string;
let telefono = 930000000;
let externo = 0;
let entregas: string[] = [];

async function cliente(opciones: { control?: boolean; aceptado?: boolean } = {}) {
  telefono += 1;
  const { rows } = await db.query(
    `INSERT INTO clientes (negocio_id, telefono, correo, nombre, codigo, token_wallet, acepto_datos_en, acepto_marketing_en, grupo_control)
     VALUES ($1,$2,'c@d.cl','Ana',$3,$4,$5,now(),$6) RETURNING *`,
    [negocio.id, `+56${telefono}`, String(telefono).slice(-6), `tk-${telefono}`, opciones.aceptado === false ? null : new Date(), opciones.control ?? false],
  );
  return rows[0];
}
const vender = (codigo: string, fecha = new Date(), anulada = false, id?: string) => {
  externo += 1;
  return comoNegocio(negocio.id, () => registrarVenta(conexion, {
    externo_id: id ?? `r${externo}`, fecha: fecha.toISOString(), total: 2000, canal: 'salon', medio_pago: 'x', local: 'x', anulada,
    codigo_cliente: codigo, items: [{ nombre: 'Latte', categoria: 'C', cantidad: 1, precio_unitario: 2000, total: 2000 }],
  }, {}));
};
const avisosDe = async (id: string) => (await db.query('SELECT * FROM avisos WHERE cliente_id = $1 ORDER BY creado_en', [id])).rows;
const saldo = async (id: string) => (await db.query('SELECT COALESCE(SUM(delta),0)::int s FROM movimientos_sellos WHERE cliente_id = $1', [id])).rows[0].s;

before(async () => {
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar();
  negocio = (await db.query(`INSERT INTO negocios (slug, nombre, clave_panel) VALUES ('rev','Café Rev','x') RETURNING id, nombre, zona_horaria, regalo_cumple`)).rows[0];
  conexion = (await db.query(`INSERT INTO conexiones (negocio_id, tipo, nombre, llave_hash) VALUES ($1,'generica','g',$2) RETURNING id, negocio_id, tipo`, [negocio.id, hashLlave(llave)])).rows[0];
  programa = (await db.query(`INSERT INTO programas (negocio_id, nombre, premio, meta, modo) VALUES ($1,'Cafés','un café gratis',4,'por_compra') RETURNING id`, [negocio.id])).rows[0].id;
  await new Promise<void>((listo) => { servidor = crearApp().listen(0, () => listo()); });
  url = `http://localhost:${(servidor.address() as any).port}`;
});
beforeEach(() => { entregas = []; configurarEntrega(async (a) => { entregas.push(a.cliente_id); }); });
after(async () => { servidor.close(); await db.end(); });

test('1. en la tarjeta de Apple solo el campo del aviso hace sonar el teléfono', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wallet-'));
  const p = (n: string) => join(dir, n);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', p('k.pem'), '-out', p('c.pem'), '-days', '1', '-subj', '/CN=p'], { stdio: 'ignore' });
  Object.assign(process.env, { APPLE_PASS_TYPE_ID: 'pass.cl.p', APPLE_TEAM_ID: 'ABCDE12345', APPLE_CERT_PATH: p('c.pem'), APPLE_KEY_PATH: p('k.pem'), APPLE_WWDR_PATH: p('c.pem') });
  const c = await cliente();
  for (let i = 0; i < 4; i++) await vender(c.codigo);
  await db.query(`INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave, estado, reclamado_en) VALUES ($1,$2,'manual','Hola','z','enviado',now())`, [negocio.id, c.id]);
  const pase = await fetch(`${url}/tarjeta/${c.token_wallet}/apple.pkpass`);
  writeFileSync(p('t.pkpass'), Buffer.from(await pase.arrayBuffer()));
  const json = JSON.parse(execFileSync('unzip', ['-p', p('t.pkpass'), 'pass.json'], { encoding: 'utf8' }));
  const campos = Object.values(json.storeCard).flat() as { key: string; changeMessage?: string }[];
  assert.deepEqual(campos.filter((f) => f.changeMessage).map((f) => f.key), ['aviso']);
  assert.ok(campos.some((f) => f.key === 'clave'), 'la clave del premio sigue visible');
  for (const k of ['APPLE_PASS_TYPE_ID', 'APPLE_TEAM_ID', 'APPLE_CERT_PATH', 'APPLE_KEY_PATH', 'APPLE_WWDR_PATH']) delete process.env[k];
});

test('2. cambiar el texto de cercanía o las ubicaciones avanza la fecha de la tarjeta', async () => {
  const c = await cliente();
  await db.query(`UPDATE clientes SET tarjeta_cambiada_en = now() - interval '1 day', creado_en = now() - interval '1 day' WHERE id = $1`, [c.id]);
  const antes = (await comoNegocio(negocio.id, () => tarjetaPorId(c.id)))!.actualizada_en;
  await db.query(`INSERT INTO ofertas (negocio_id, fecha, titulo) VALUES ($1, (now() AT TIME ZONE 'America/Santiago')::date, 'Latte 2x1')`, [negocio.id]);
  await procesoMatinal(negocio);
  const despues = (await comoNegocio(negocio.id, () => tarjetaPorId(c.id)))!.actualizada_en;
  assert.ok(despues > antes);
  await new Promise((r) => setTimeout(r, 20));
  const r = await fetch(`${url}/v1/ubicaciones`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-api-key': llave }, body: JSON.stringify([{ nombre: 'L', latitud: -36.8, longitud: -73 }]) });
  assert.equal(r.status, 200);
  assert.ok((await comoNegocio(negocio.id, () => tarjetaPorId(c.id)))!.actualizada_en > despues);
  await db.query('DELETE FROM ofertas');
});

test('3. dos copias despachando a la vez no se saltan el tope', async () => {
  await db.query(`UPDATE avisos SET estado = 'omitido' WHERE estado = 'pendiente'`);
  const c = await cliente();
  await db.query(`INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave, estado, reclamado_en) VALUES ($1,$2,'oferta','a','e1','enviado',now())`, [negocio.id, c.id]);
  for (const k of ['p1', 'p2']) await db.query(`INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave) VALUES ($1,$2,'oferta','b',$3)`, [negocio.id, c.id, k]);
  // Frena a propósito el paso entre reclamar y confirmar, donde estaba la carrera.
  await db.query(`CREATE FUNCTION frenar() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.estado = 'enviando' THEN PERFORM pg_sleep(0.4); END IF; RETURN NEW; END $$;
                  CREATE TRIGGER frenar BEFORE UPDATE ON avisos FOR EACH ROW EXECUTE FUNCTION frenar();`);
  try {
    await Promise.all([despachar(1), despachar(1)]);
  } finally {
    await db.query('DROP TRIGGER frenar ON avisos; DROP FUNCTION frenar();');
  }
  const estados = (await avisosDe(c.id)).map((a) => `${a.clave}:${a.estado}:${a.motivo_omision ?? ''}`).sort();
  assert.equal(estados.filter((e) => e.includes(':enviado:')).length, 2, estados.join(' | '));
});

test('4. al pasar cerca no se muestra oferta a quien ya llegó al tope', async () => {
  const c = await cliente();
  for (const k of ['a', 'b']) await db.query(`INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave, estado, reclamado_en) VALUES ($1,$2,'oferta','x',$3,'enviado',now())`, [negocio.id, c.id, k]);
  await db.query(`INSERT INTO ofertas (negocio_id, fecha, titulo) VALUES ($1, (now() AT TIME ZONE 'America/Santiago')::date, 'Latte 2x1')`, [negocio.id]);
  await procesoMatinal(negocio);
  assert.equal((await db.query('SELECT texto_cercania FROM clientes WHERE id = $1', [c.id])).rows[0].texto_cercania, null);
  await db.query('DELETE FROM ofertas');
});

test('5. "te falta uno" no sale si el cliente ya ganó el premio', async () => {
  const c = await cliente();
  for (let i = 0; i < 4; i++) await vender(c.codigo);
  await db.query(`UPDATE avisos SET programado_para = now() WHERE cliente_id = $1`, [c.id]);
  await despachar();
  const falta = (await avisosDe(c.id)).find((a) => a.tipo === 'falta_uno');
  assert.equal(falta.estado, 'omitido');
  assert.equal(falta.motivo_omision, 'ya_no_aplica');
  assert.ok(!entregas.includes(c.id) || (await avisosDe(c.id)).filter((a) => a.estado === 'enviado').every((a) => a.tipo !== 'falta_uno'));
});

test('6. si los sellos vencen, el ciclo nuevo vuelve a avisar "te falta uno"', async () => {
  const c = await cliente();
  for (const d of [200, 199, 198]) await vender(c.codigo, new Date(Date.now() - d * 86_400_000));
  await vencerTodo();
  assert.equal(await saldo(c.id), 0);
  for (let i = 0; i < 3; i++) await vender(c.codigo);
  assert.equal((await avisosDe(c.id)).filter((a) => a.tipo === 'falta_uno').length, 2);
});

test('7. anular una compra no se come el regalo de cumpleaños', async () => {
  const c = await cliente();
  await vender(c.codigo, new Date(), false, `anular-${c.id}`);
  await db.query(`INSERT INTO premios (cliente_id, programa_id, descripcion, vence_en, clave) VALUES ($1,$2,'un pastel',now() + interval '7 days','1111')`, [c.id, programa]);
  await db.query(`INSERT INTO movimientos_sellos (cliente_id, programa_id, delta, motivo) VALUES ($1,$2,-1,'premio')`, [c.id, programa]);
  await vender(c.codigo, new Date(), true, `anular-${c.id}`);
  const { rows } = await db.query('SELECT estado FROM premios WHERE cliente_id = $1', [c.id]);
  assert.deepEqual(rows.map((r) => r.estado), ['disponible']);
});

test('8. el primer sello suena aunque el local tenga dos programas', async () => {
  const otro = (await db.query(`INSERT INTO programas (negocio_id, nombre, premio, meta, modo) VALUES ($1,'Visitas','10%',10,'por_compra') RETURNING id`, [negocio.id])).rows[0].id;
  const c = await cliente();
  await vender(c.codigo);
  assert.deepEqual((await avisosDe(c.id)).map((a) => a.tipo), ['primer_sello']);
  await db.query('UPDATE programas SET activo = false WHERE id = $1', [otro]);
});

test('9. sin programa activo el saludo de cumpleaños no promete regalo', async () => {
  const c = await cliente();
  const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Santiago' }));
  await db.query('UPDATE clientes SET cumple_dia = $2, cumple_mes = $3 WHERE id = $1', [c.id, hoy.getDate(), hoy.getMonth() + 1]);
  await db.query('UPDATE programas SET activo = false WHERE negocio_id = $1', [negocio.id]);
  try {
    await procesoNocturno({ ...negocio, regalo_cumple: 'un postre' });
  } finally {
    await db.query('UPDATE programas SET activo = true WHERE id = $1', [programa]);
  }
  const [aviso] = (await avisosDe(c.id)).filter((a) => a.tipo === 'cumpleanos');
  assert.equal(aviso.mensaje, 'Feliz cumpleaños de parte de Café Rev.');
  assert.equal((await db.query('SELECT 1 FROM premios WHERE cliente_id = $1', [c.id])).rowCount, 0);
});

test('10. si una tarea diaria falla, el próximo latido la reintenta', async () => {
  let corridas = 0;
  const tarea = async () => { corridas += 1; if (corridas === 1) throw new Error('falló'); };
  await unaVezAlDia('prueba', '2026-11-14', tarea);
  await unaVezAlDia('prueba', '2026-11-14', tarea);
  await unaVezAlDia('prueba', '2026-11-14', tarea);
  assert.equal(corridas, 2);
});

test('11. si Apple falla y Google no, el reintento no repite Google', async () => {
  const c = await cliente();
  await db.query(`INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave) VALUES ($1,$2,'premio','Ganaste','g')`, [negocio.id, c.id]);
  const llamadas: string[] = [];
  let primera = true;
  configurarEntrega(async (aviso, listo) => {
    if (aviso.cliente_id !== c.id) return;
    for (const canal of ['apple', 'google'].filter((x) => !aviso.canales_ok.includes(x))) {
      llamadas.push(canal);
      if (canal === 'apple' && primera) { primera = false; continue; }
      await listo(canal);
    }
    if (!(await db.query('SELECT canales_ok FROM avisos WHERE id = $1', [aviso.id])).rows[0].canales_ok.includes('apple')) throw new Error('Apple caído');
  });
  await despachar();
  await db.query(`UPDATE avisos SET programado_para = now() WHERE cliente_id = $1`, [c.id]);
  await despachar();
  assert.deepEqual(llamadas, ['apple', 'google', 'apple']);
  assert.equal((await avisosDe(c.id))[0].estado, 'enviado');
});

test('12. un cumpleaños que no existe no se guarda', async () => {
  const c = await cliente({ aceptado: false });
  await fetch(`${url}/tarjeta/${c.token_wallet}/aceptar`, {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ acepta: 'si', cumple_dia: '31', cumple_mes: '2' }),
  });
  const { rows } = await db.query('SELECT acepto_datos_en, cumple_dia, cumple_mes FROM clientes WHERE id = $1', [c.id]);
  assert.ok(rows[0].acepto_datos_en);
  assert.deepEqual([rows[0].cumple_dia, rows[0].cumple_mes], [null, null]);
});
