import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://fidelizacion:local@localhost:55440/fidelizacion_test';
process.env.SESSION_SECRET = 'v'.repeat(40);
process.env.NODE_ENV = 'test';

const { comoNegocio, poolPropietario: db } = await import('../src/db.js');
const { migrar } = await import('../src/migrar.js');
const { crearApp } = await import('../src/app.js');
const { registrarVenta } = await import('../src/motor.js');
const { configurarEntrega, despachar } = await import('../src/avisos.js');
const { calcularCostumbres } = await import('../src/costumbres.js');
const { procesoHoraHabitual, procesoMatinal, procesoNocturno, borrarInscripcionesVencidas, latido } = await import('../src/procesos.js');
const { datosDashboard, vistaDashboard } = await import('../src/dashboard.js');
const { datosSemana } = await import('../src/avisos-panel.js');
const { hashClave, hashLlave } = await import('../src/seguridad.js');

let servidor: Server;
let url: string;
const llave = 'llave-avisos';
let negocio: { id: string; nombre: string; zona_horaria: string; regalo_cumple: string | null };
let conexion: { id: string; negocio_id: string; tipo: string };
let programa: string;
let entregados: { tipo: string; cliente_id: string; mensaje: string }[] = [];
let telefono = 920000000;
let externo = 0;

const horas = (n: number) => new Date(Date.now() + n * 3_600_000);
const dias = (n: number) => horas(24 * n);
const api = (ruta: string, init: RequestInit = {}) =>
  fetch(`${url}${ruta}`, { ...init, headers: { 'content-type': 'application/json', 'x-api-key': llave, ...(init.headers ?? {}) } });

async function cliente(opciones: { marketing?: boolean; control?: boolean; aceptado?: boolean } = {}) {
  telefono += 1;
  const { rows } = await db.query(
    `INSERT INTO clientes (negocio_id, telefono, correo, nombre, codigo, token_wallet, acepto_datos_en, acepto_marketing_en, grupo_control)
     VALUES ($1, $2, 'c@d.cl', $3, $4, $5, $6, $7, $8) RETURNING *`,
    [negocio.id, `+56${telefono}`, `Cliente ${telefono}`, String(telefono).slice(-6), `tok-${telefono}`,
      opciones.aceptado === false ? null : new Date(), opciones.marketing === false ? null : new Date(), opciones.control ?? false],
  );
  return rows[0];
}

const vender = (codigo: string | null, fecha: Date = new Date(), producto = 'Latte', total = 3000) => {
  externo += 1;
  return comoNegocio(negocio.id, () => registrarVenta(conexion, {
    externo_id: `v${externo}`, fecha: fecha.toISOString(), total, canal: 'salon', medio_pago: 'débito', local: 'Centro', anulada: false,
    codigo_cliente: codigo, items: [{ nombre: producto, categoria: 'Cafetería', cantidad: 1, precio_unitario: total, total }],
  }, {}));
};
const avisosDe = async (clienteId: string) => (await db.query('SELECT * FROM avisos WHERE cliente_id = $1 ORDER BY creado_en', [clienteId])).rows;
const ponerOferta = (titulo: string, producto: string | null = null, para = 'todos') => db.query(
  `INSERT INTO ofertas (negocio_id, fecha, titulo, producto, para) VALUES ($1, (now() AT TIME ZONE 'America/Santiago')::date, $2, $3, $4)`,
  [negocio.id, titulo, producto, para],
);

before(async () => {
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar();
  const { rows } = await db.query(`INSERT INTO negocios (slug, nombre, clave_panel) VALUES ('cafe','Café Uno',$1) RETURNING id, nombre, zona_horaria, regalo_cumple`, [hashClave('clave-panel')]);
  negocio = rows[0];
  conexion = (await db.query(`INSERT INTO conexiones (negocio_id, tipo, nombre, llave_hash) VALUES ($1,'generica','g',$2) RETURNING id, negocio_id, tipo`, [negocio.id, hashLlave(llave)])).rows[0];
  programa = (await db.query(`INSERT INTO programas (negocio_id, nombre, premio, meta, modo) VALUES ($1,'Cafés','un café gratis',4,'por_compra') RETURNING id`, [negocio.id])).rows[0].id;
  await new Promise<void>((listo) => { servidor = crearApp().listen(0, () => listo()); });
  url = `http://localhost:${(servidor.address() as any).port}`;
});
beforeEach(() => {
  entregados = [];
  configurarEntrega(async (a) => { entregados.push(a); });
});
after(async () => { servidor.close(); await db.end(); });

test('cada compra avisa una sola cosa, la más importante', async () => {
  const c = await cliente();
  await vender(c.codigo);
  await vender(c.codigo);
  await vender(c.codigo);
  await vender(c.codigo);
  const tipos = (await avisosDe(c.id)).map((a) => a.tipo);
  assert.deepEqual(tipos, ['primer_sello', 'mitad', 'falta_uno', 'premio']);
  const faltaUno = (await avisosDe(c.id)).find((a) => a.tipo === 'falta_uno');
  assert.ok(new Date(faltaUno.programado_para) > horas(6), 'te falta uno sale mañana, no de inmediato');
  assert.equal((await db.query('SELECT texto_cercania FROM clientes WHERE id = $1', [c.id])).rows[0].texto_cercania, 'Te falta 1 sello para un café gratis.');
});

test('sin tarjeta aceptada no hay avisos, y cada sello suena solo si el local lo pide', async () => {
  const pendiente = await cliente({ aceptado: false });
  await vender(pendiente.codigo);
  assert.equal((await avisosDe(pendiente.id)).length, 0);
  const c = await cliente();
  await vender(c.codigo);
  await vender(c.codigo, new Date(), 'Pan', 0);
  await db.query('UPDATE negocios SET avisar_cada_sello = true WHERE id = $1', [negocio.id]);
  await vender(c.codigo);
  await vender(c.codigo);
  await db.query('UPDATE negocios SET avisar_cada_sello = false WHERE id = $1', [negocio.id]);
  // La tercera compra pasa la mitad (gana a cada sello); la cuarta suena por cada sello y programa el que falta uno.
  assert.deepEqual((await avisosDe(c.id)).map((a) => a.tipo).sort(), ['falta_uno', 'mitad', 'primer_sello', 'sello']);
});

test('reenviar una venta no repite el aviso', async () => {
  const c = await cliente();
  externo += 1;
  const venta = { externo_id: `dup${externo}`, fecha: new Date().toISOString(), total: 1000, canal: 'salon', medio_pago: 'x', local: 'x', anulada: false,
    codigo_cliente: c.codigo, items: [{ nombre: 'Latte', categoria: 'C', cantidad: 1, precio_unitario: 1000, total: 1000 }] };
  await Promise.all([1, 2, 3].map(() => comoNegocio(negocio.id, () => registrarVenta(conexion, venta, {}))));
  assert.equal((await avisosDe(c.id)).length, 1);
});

test('las ofertas piden permiso, respetan el tope y no llegan al grupo de control', async () => {
  const conPermiso = await cliente();
  const sinPermiso = await cliente({ marketing: false });
  const control = await cliente({ control: true });
  for (const c of [conPermiso, sinPermiso, control]) {
    for (let i = 0; i < 3; i++) {
      await db.query(`INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave) VALUES ($1,$2,'oferta','Hoy 20%',$3)`, [negocio.id, c.id, `t${i}`]);
    }
    await db.query(`INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave) VALUES ($1,$2,'premio','Ganaste','p')`, [negocio.id, c.id]);
  }
  await despachar();
  const estados = async (id: string) => (await avisosDe(id)).map((a) => `${a.tipo}:${a.estado}:${a.motivo_omision ?? ''}`).sort();
  assert.deepEqual(await estados(conPermiso.id), ['oferta:enviado:', 'oferta:enviado:', 'oferta:omitido:tope_semanal', 'premio:enviado:']);
  assert.deepEqual(await estados(sinPermiso.id), ['oferta:omitido:sin_permiso_marketing', 'oferta:omitido:sin_permiso_marketing', 'oferta:omitido:sin_permiso_marketing', 'premio:enviado:']);
  assert.deepEqual(await estados(control.id), ['oferta:omitido:grupo_control', 'oferta:omitido:grupo_control', 'oferta:omitido:grupo_control', 'premio:enviado:']);
  const ids = [conPermiso.id, sinPermiso.id, control.id];
  assert.equal(entregados.filter((a) => ids.includes(a.cliente_id)).length, 5);
});

test('si la entrega falla se reintenta, y al quinto intento queda fallido', async () => {
  const c = await cliente();
  await db.query(`INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave) VALUES ($1,$2,'premio','Ganaste','f')`, [negocio.id, c.id]);
  configurarEntrega(async () => { throw new Error('Apple caído'); });
  for (let i = 1; i <= 5; i++) {
    await despachar();
    const [aviso] = await avisosDe(c.id);
    assert.equal(aviso.intentos, i);
    assert.equal(aviso.estado, i < 5 ? 'pendiente' : 'fallido');
    assert.equal(aviso.ultimo_error, 'Apple caído');
    await db.query(`UPDATE avisos SET programado_para = now() WHERE id = $1`, [aviso.id]);
  }
});

test('dos despachos a la vez nunca entregan dos veces', async () => {
  const clientes = await Promise.all(Array.from({ length: 10 }, () => cliente()));
  for (const c of clientes) await db.query(`INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave) VALUES ($1,$2,'premio','Ganaste','par')`, [negocio.id, c.id]);
  configurarEntrega(async (a) => { await new Promise((r) => setTimeout(r, 20)); entregados.push(a); });
  await Promise.all([despachar(), despachar(), despachar()]);
  const nuestros = entregados.filter((a) => clientes.some((c) => c.id === a.cliente_id));
  assert.equal(nuestros.length, 10);
  assert.equal(new Set(nuestros.map((a) => a.cliente_id)).size, 10);
});

test('costumbres: fiel, se está yendo, hora habitual local y favorito', async () => {
  const fiel = await cliente();
  for (let d = 1; d <= 9; d++) await vender(fiel.codigo, new Date(dias(-d).setUTCHours(11, 30, 0, 0)), d % 3 ? 'Latte' : 'Pan');
  const yendo = await cliente();
  for (const d of [30, 28, 26, 24]) await vender(yendo.codigo, dias(-d));
  await comoNegocio(negocio.id, () => calcularCostumbres());
  const ver = async (id: string) => (await db.query('SELECT * FROM costumbres WHERE cliente_id = $1', [id])).rows[0];
  const f = await ver(fiel.id);
  assert.equal(f.fiel, true);
  assert.equal(f.se_va, false);
  assert.equal(f.minuto_habitual, 8 * 60 + 30, '11:30 UTC son las 8:30 en Santiago en noviembre');
  assert.equal(f.favorito, 'Latte');
  const y = await ver(yendo.id);
  assert.equal(y.fiel, false);
  assert.equal(y.se_va, true, 'venía cada 2 días y lleva 24 sin venir');
});

test('a su hora habitual llega la oferta de su producto favorito, una vez al día', async () => {
  const c = await cliente();
  await db.query(
    `INSERT INTO costumbres (cliente_id, negocio_id, visitas_periodo, dias_distintos, minuto_habitual, favorito, fiel, se_va, calculado_en)
     VALUES ($1, $2, 10, 10, 600, 'Latte', true, false, now())`, [c.id, negocio.id]);
  const lejos = await cliente();
  await db.query(
    `INSERT INTO costumbres (cliente_id, negocio_id, visitas_periodo, dias_distintos, minuto_habitual, favorito, fiel, se_va, calculado_en)
     VALUES ($1, $2, 10, 10, 1200, 'Latte', true, false, now())`, [lejos.id, negocio.id]);
  await ponerOferta('Hoy todo 10%');
  await ponerOferta('Hoy tu latte tiene 20%', 'latte');
  const nueveYMedia = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Santiago' }));
  const ahora = new Date(Date.now() + ((9 * 60 + 30) - (nueveYMedia.getHours() * 60 + nueveYMedia.getMinutes())) * 60_000);
  await procesoHoraHabitual(negocio, ahora);
  await procesoHoraHabitual(negocio, new Date(ahora.getTime() + 60_000));
  const avisos = await avisosDe(c.id);
  assert.deepEqual(avisos.map((a) => a.mensaje), ['Hoy tu latte tiene 20%']);
  assert.equal((await avisosDe(lejos.id)).length, 0, 'a quien viene a las 20:00 no le llega en la mañana');
  await db.query('DELETE FROM ofertas');
});

test('el texto de cercanía prioriza el premio, después lo que falta y después la oferta', async () => {
  const conPremio = await cliente();
  await db.query(`INSERT INTO premios (cliente_id, programa_id, vence_en, clave) VALUES ($1,$2,now() + interval '3 days','1234')`, [conPremio.id, programa]);
  const conOferta = await cliente();
  const control = await cliente({ control: true });
  await ponerOferta('Hoy todo 10%');
  const cambiados = await procesoMatinal(negocio);
  const texto = async (id: string) => (await db.query('SELECT texto_cercania FROM clientes WHERE id = $1', [id])).rows[0].texto_cercania;
  assert.equal(await texto(conPremio.id), 'Tienes un café gratis esperándote.');
  assert.equal(await texto(conOferta.id), 'Hoy todo 10%');
  assert.equal(await texto(control.id), null, 'el grupo de control no recibe ofertas ni por cercanía');
  assert.ok(cambiados.includes(conOferta.id));
  assert.ok(!(await procesoMatinal(negocio)).includes(conOferta.id), 'si nada cambió no se vuelve a empujar');
  await db.query('DELETE FROM ofertas');
});

test('cada noche: premio por vencer, sellos por vencer y cumpleaños con regalo, una sola vez', async () => {
  const c = await cliente();
  await db.query(`INSERT INTO premios (cliente_id, programa_id, vence_en, clave) VALUES ($1,$2,now() + interval '3 days','1234')`, [c.id, programa]);
  const conSellos = await cliente();
  await vender(conSellos.codigo, dias(-178));
  const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Santiago' }));
  const cumple = await cliente();
  await db.query('UPDATE clientes SET cumple_dia = $2, cumple_mes = $3 WHERE id = $1', [cumple.id, hoy.getDate(), hoy.getMonth() + 1]);
  const conRegalo = { ...negocio, regalo_cumple: 'un pastel' };
  await procesoNocturno(conRegalo);
  await procesoNocturno(conRegalo);
  assert.deepEqual((await avisosDe(c.id)).map((a) => a.tipo), ['premio_por_vencer']);
  assert.ok((await avisosDe(conSellos.id)).some((a) => a.tipo === 'sellos_por_vencer'));
  assert.deepEqual((await avisosDe(cumple.id)).map((a) => a.mensaje), ['Feliz cumpleaños de parte de Café Uno. Tu regalo: un pastel.']);
  const regalos = (await db.query('SELECT descripcion FROM premios WHERE cliente_id = $1', [cumple.id])).rows;
  assert.deepEqual(regalos.map((r) => r.descripcion), ['un pastel']);
});

test('quien no acepta en 30 días se borra y sus compras quedan sin nombre', async () => {
  const c = await cliente({ aceptado: false });
  const venta = await vender(c.codigo);
  await db.query(`UPDATE clientes SET creado_en = now() - interval '31 days' WHERE id = $1`, [c.id]);
  assert.ok((await borrarInscripcionesVencidas()) >= 1);
  assert.equal((await db.query('SELECT 1 FROM clientes WHERE id = $1', [c.id])).rowCount, 0);
  assert.equal((await db.query('SELECT cliente_id FROM compras WHERE id = $1', [venta.compra_id])).rows[0].cliente_id, null);
});

test('las tareas diarias corren una sola vez aunque haya varias copias', async () => {
  await db.query('DELETE FROM procesos_corridos');
  const madrugada = new Date(Date.now());
  await Promise.all([latido(madrugada), latido(madrugada), latido(madrugada)]);
  const { rows } = await db.query(`SELECT nombre, COUNT(*)::int AS n FROM procesos_corridos GROUP BY nombre`);
  assert.ok(rows.every((r) => r.n === 1));
});

test('dashboard: fieles de ayer, grupo de control y aislamiento de las tablas nuevas', async () => {
  await db.query('DELETE FROM avisos; DELETE FROM costumbres');
  const fiel = await cliente();
  for (let d = 1; d <= 9; d++) await vender(fiel.codigo, dias(-d));
  await comoNegocio(negocio.id, () => calcularCostumbres());
  const datos = await comoNegocio(negocio.id, () => datosDashboard());
  assert.ok(datos.total_fieles >= 1);
  assert.ok(datos.fieles_ayer >= 1);
  assert.equal(datos.control.ventas_extra, null, 'sin 5 clientes en cada grupo no se inventa un número');
  assert.ok(datos.productos_fieles.some((p) => p.producto === 'Latte'));

  const otro = (await db.query(`INSERT INTO negocios (slug, nombre, clave_panel) VALUES ('otro','Otro','x') RETURNING id`)).rows[0].id;
  const ajenos = await comoNegocio(otro, () => datosDashboard());
  assert.equal(ajenos.total_fieles, 0);
  assert.equal(ajenos.mejores.length, 0);
  for (const tabla of ['costumbres', 'avisos', 'ofertas', 'ubicaciones']) {
    const { rows } = await comoNegocio(otro, () => import('../src/db.js').then(({ pool }) => pool.query(`SELECT count(*)::int n FROM ${tabla}`)));
    assert.equal(rows[0].n, 0, tabla);
  }
});

test('inicio: fieles semana a semana, el período elegido y la vista sin datos', async () => {
  await db.query('DELETE FROM avisos; DELETE FROM costumbres');
  const fiel = await cliente();
  for (let d = 1; d <= 9; d++) await vender(fiel.codigo, dias(-d));
  await vender(null, dias(-1));
  await comoNegocio(negocio.id, () => calcularCostumbres());
  const semana = await comoNegocio(negocio.id, () => datosDashboard());
  assert.equal(semana.fieles_semanas.length, 12);
  assert.ok(semana.fieles_semanas[11]! >= 1, 'hoy es fiel');
  assert.equal(semana.fieles_semanas[0], 0, 'hace 11 semanas no había compras');
  assert.equal(semana.periodo.cual, '7');
  assert.ok(semana.periodo.volvieron >= 1, 'volvió en la semana y ya había venido antes');
  assert.ok(semana.periodo.sellos >= 1);
  assert.ok(semana.con_tarjeta.total > semana.con_tarjeta.ventas, 'una venta sin tarjeta cuenta en el total');
  assert.ok(semana.ultima_venta);
  const hoy = await comoNegocio(negocio.id, () => datosDashboard(new Date(), 'hoy'));
  assert.equal(hoy.periodo.cual, 'hoy');
  assert.ok(hoy.periodo.sellos <= semana.periodo.sellos);
  const html = vistaDashboard('cafe', semana, { nombre: 'Daniela Soto' });
  assert.match(html, /Daniela/);
  assert.match(html, /cliente/);

  const otro = (await db.query(`INSERT INTO negocios (slug, nombre, clave_panel) VALUES ('vacio','Vacío','x') RETURNING id`)).rows[0].id;
  const vacio = await comoNegocio(otro, () => datosDashboard());
  assert.deepEqual(vacio.fieles_semanas, Array(12).fill(0));
  assert.equal(vacio.premios_listos.cantidad, 0);
  assert.equal(vacio.ultima_venta, null);
  const sinDatos = vistaDashboard('vacio', vacio);
  assert.match(sinDatos, /Todavía no tienes/);
  assert.match(sinDatos, /Todavía no llegan ventas/);
  assert.doesNotMatch(sinDatos, /inicio\/aviso/, 'sin nadie a quien avisar no hay botones de aviso');
});

test('inicio: avisos a los que tienen premio listo y a los que están a un paso', async () => {
  await db.query('DELETE FROM avisos');
  const listo = await cliente();
  for (let i = 0; i < 4; i++) await vender(listo.codigo, horas(-1 - i));
  const cerca = await cliente();
  for (let i = 0; i < 3; i++) await vender(cerca.codigo, horas(-1 - i));
  const lejos = await cliente();
  await vender(lejos.codigo, horas(-1));
  const datos = await comoNegocio(negocio.id, () => datosDashboard());
  assert.ok(datos.premios_listos.cantidad >= 1);
  assert.ok(datos.cerca_del_premio >= 1);
  const manda = async (segmento: string) => {
    await db.query("DELETE FROM avisos WHERE tipo = 'manual'");
    assert.equal((await api('/v1/avisos', { method: 'POST', body: JSON.stringify({ segmento, mensaje: 'Hola' }) })).status, 202);
    return (await db.query("SELECT cliente_id FROM avisos WHERE tipo = 'manual'")).rows.map((r) => r.cliente_id);
  };
  const conPremio = await manda('premio_listo');
  assert.ok(conPremio.includes(listo.id) && !conPremio.includes(lejos.id));
  const aUnPaso = await manda('cerca');
  assert.ok(aUnPaso.includes(cerca.id) && !aUnPaso.includes(lejos.id) && !aUnPaso.includes(listo.id));
});

test('avisos: cada oferta de la semana sabe a cuántos les llegó y cuántos volvieron', async () => {
  await db.query('DELETE FROM avisos');
  const { rows: [{ ayer }] } = await db.query(`SELECT to_char((now() AT TIME ZONE 'America/Santiago')::date - 1, 'YYYY-MM-DD') ayer`);
  await db.query(`INSERT INTO ofertas (negocio_id, fecha, titulo, para) VALUES ($1, $2, 'Ayer latte 20%', 'todos')`, [negocio.id, ayer]);
  const volvio = await cliente();
  const noVolvio = await cliente();
  for (const c of [volvio, noVolvio]) {
    await db.query(`INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave, estado, enviado_en) VALUES ($1, $2, 'oferta', 'Ayer latte 20%', $3, 'enviado', now() - interval '20 hours')`, [negocio.id, c.id, `dia:${ayer}`]);
  }
  await vender(volvio.codigo, horas(-2));
  // La semana de ayer: si hoy es lunes, ayer cayó en la semana anterior.
  const lunes = (await db.query(`SELECT extract(isodow FROM (now() AT TIME ZONE 'America/Santiago')) = 1 AS es`)).rows[0].es;
  const semana = await comoNegocio(negocio.id, () => datosSemana(lunes ? -1 : 0));
  const oferta = semana.dias.flatMap((d) => d.ofertas).find((o) => o.titulo === 'Ayer latte 20%')!;
  assert.equal(oferta.llegaron, 2);
  assert.equal(oferta.volvieron, 1);
  assert.equal(semana.dias.length, 7);
  assert.ok(semana.automaticos.every((a) => a.tipo !== 'oferta'));
  const otro = (await db.query(`INSERT INTO negocios (slug, nombre, clave_panel) VALUES ('ajeno-semana','Ajeno','x') RETURNING id`)).rows[0].id;
  const ajena = await comoNegocio(otro, () => datosSemana(lunes ? -1 : 0));
  assert.equal(ajena.dias.flatMap((d) => d.ofertas).length, 0, 'otro local no ve las ofertas');
});

test('API: ofertas, ubicaciones, reglas, aviso manual y dashboard', async () => {
  const oferta = await api('/v1/ofertas', { method: 'POST', body: JSON.stringify({ titulo: 'Hoy 2x1 en medialunas', para: 'fieles' }) });
  assert.equal(oferta.status, 201);
  const { id } = await oferta.json() as any;
  assert.equal(((await (await api('/v1/ofertas')).json()) as any[]).length, 1);
  assert.equal((await api(`/v1/ofertas/${id}`, { method: 'DELETE' })).status, 204);
  assert.equal(((await (await api('/v1/ofertas')).json()) as any[]).length, 0);

  const once = Array.from({ length: 11 }, (_, i) => ({ nombre: `L${i}`, latitud: -36.8, longitud: -73.05 }));
  assert.equal((await api('/v1/ubicaciones', { method: 'PUT', body: JSON.stringify(once) })).status, 400);
  assert.equal((await api('/v1/ubicaciones', { method: 'PUT', body: JSON.stringify(once.slice(0, 2)) })).status, 200);

  const reglas = await api('/v1/configuracion', { method: 'PATCH', body: JSON.stringify({ fiel_visitas: 6, regalo_cumple: 'un café' }) });
  assert.deepEqual(await reglas.json(), { fiel_visitas: 6, fiel_dias: 30, avisar_cada_sello: false, regalo_cumple: 'un café' });
  assert.equal((await api('/v1/configuracion', { method: 'PATCH', body: JSON.stringify({ fiel_visitas: 0 }) })).status, 400);

  const c = await cliente();
  const manual = await api('/v1/avisos', { method: 'POST', body: JSON.stringify({ id_tarjeta: c.codigo, mensaje: 'Te echamos de menos' }) });
  assert.deepEqual(await manual.json(), { encolados: 1 });
  assert.equal((await api('/v1/avisos', { method: 'POST', body: JSON.stringify({ mensaje: 'x' }) })).status, 400);
  assert.equal((await api('/v1/dashboard')).status, 200);
});

test('la tarjeta de Apple lleva el último aviso y el texto para cuando pasa cerca', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wallet-'));
  const p = (n: string) => join(dir, n);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', p('k.pem'), '-out', p('c.pem'), '-days', '1', '-subj', '/CN=prueba'], { stdio: 'ignore' });
  Object.assign(process.env, { APPLE_PASS_TYPE_ID: 'pass.cl.prueba', APPLE_TEAM_ID: 'ABCDE12345', APPLE_CERT_PATH: p('c.pem'), APPLE_KEY_PATH: p('k.pem'), APPLE_WWDR_PATH: p('c.pem') });
  const c = await cliente();
  await db.query(`UPDATE clientes SET texto_cercania = 'Hoy tu latte tiene 20%' WHERE id = $1`, [c.id]);
  await db.query(`INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave, estado, reclamado_en) VALUES ($1,$2,'premio','Ganaste un café','x','enviado',now())`, [negocio.id, c.id]);
  const pase = await fetch(`${url}/tarjeta/${c.token_wallet}/apple.pkpass`);
  assert.equal(pase.status, 200);
  writeFileSync(p('t.pkpass'), Buffer.from(await pase.arrayBuffer()));
  const json = JSON.parse(execFileSync('unzip', ['-p', p('t.pkpass'), 'pass.json'], { encoding: 'utf8' }));
  assert.equal(json.storeCard.backFields[0].value, 'Ganaste un café');
  assert.equal(json.storeCard.backFields[0].changeMessage, '%@');
  assert.equal(json.locations.length, 2);
  assert.equal(json.locations[0].relevantText, 'Hoy tu latte tiene 20%');
  for (const k of ['APPLE_PASS_TYPE_ID', 'APPLE_TEAM_ID', 'APPLE_CERT_PATH', 'APPLE_KEY_PATH', 'APPLE_WWDR_PATH']) delete process.env[k];
  readFileSync(p('c.pem'));
});
