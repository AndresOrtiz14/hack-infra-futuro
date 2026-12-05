// "Tu tarjeta": el local personaliza la tarjeta y el diseño llega igual a la web, Apple y Google.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://fidelizacion:local@localhost:55440/fidelizacion_test';
process.env.SESSION_SECRET = 't'.repeat(40);
process.env.NODE_ENV = 'test';

const { poolPropietario: db, comoNegocio, pool } = await import('../src/db.js');
const { migrar } = await import('../src/migrar.js');
const { crearApp } = await import('../src/app.js');
const { repartirDiseno } = await import('../src/wallet/repartir.js');
const { tarjetaPorId } = await import('../src/wallet/tarjeta.js');
const { definicionPase } = await import('../src/wallet/apple.js');
const { objetoGoogle } = await import('../src/wallet/google.js');
const { barrasSvg, paleta, tarjetaHtml, tarjetaWalletHtml, franjaSvg, coloresAurora, aurora } = await import('../src/marca/diseno.js');

let servidor: Server;
let url: string;
const form = { 'content-type': 'application/x-www-form-urlencoded' };
const post = (ruta: string, datos: Record<string, string>, cookie = '') =>
  fetch(`${url}${ruta}`, { method: 'POST', redirect: 'manual', headers: { ...form, ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(datos) });
const galleta = (r: Response) => r.headers.get('set-cookie')!.split(';')[0]!;
// Un PNG real de 1 x 1, para probar el logo.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
const BASE = { nombre: 'Café Prueba', color: '#1F4D3A', icono: 'hoja', estilo: 'timbres', movimiento: 'viva', brillo: 'si', codigo: 'qr', datos: 'Barros Arana 845, Concepción', cabecera: 'logo_nombre', letra: 'playfair', negrita: 'si' };

let dueño: { slug: string; cookie: string; id: string };
let telefono = 940000000;

async function registrar(nombre: string, correo: string) {
  const r = await post('/registro', { nombre, tu_nombre: 'Daniela', correo, clave: 'cafe-2026-uno', repite: 'cafe-2026-uno' });
  assert.equal(r.status, 200);
  const slug = (await r.text()).match(/data-destino="\/panel\/([^/"]+)\/ajustes"/)![1]!;
  const { rows } = await db.query('SELECT id FROM negocios WHERE slug = $1', [slug]);
  return { slug, cookie: galleta(r), id: rows[0].id as string };
}
async function cliente(negocioId: string, aceptado = true) {
  telefono += 1;
  const { rows } = await db.query(
    `INSERT INTO clientes (negocio_id, telefono, correo, nombre, codigo, token_wallet, acepto_datos_en)
     VALUES ($1,$2,'c@d.cl','Ana Pérez',$3,$4,$5) RETURNING *`,
    [negocioId, `+56${telefono}`, String(telefono).slice(-6), `tk-${telefono}`, aceptado ? new Date() : null]);
  return rows[0];
}

before(async () => {
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar();
  await new Promise<void>((listo) => { servidor = crearApp().listen(0, () => listo()); });
  url = `http://localhost:${(servidor.address() as any).port}`;
  dueño = await registrar('Café Prueba', 'daniela@tarjeta.cl');
  await db.query(`INSERT INTO programas (negocio_id, nombre, premio, meta, modo, sellos_iniciales) VALUES ($1,'Cafés','Café gratis',8,'por_compra',2)`, [dueño.id]);
});
after(async () => { servidor.close(); await db.end(); });

test('el dueño ve su tarjeta y la guarda; el cambio queda marcado para repartirse', async () => {
  const pagina = await fetch(`${url}/panel/${dueño.slug}/tarjeta`, { headers: { cookie: dueño.cookie } });
  assert.equal(pagina.status, 200);
  const html = await pagina.text();
  assert.match(html, /<h1[^>]*>Tu tarjeta<\/h1>/);
  assert.match(html, /aria-current="page"><svg[^]*?<span>Tu tarjeta<\/span>/, 'el menú marca dónde está');
  assert.match(html, /8 sellos para Café gratis/);
  // El código de la pantalla vive dentro de un texto: una barra de más o de menos lo rompe sin que nada avise.
  for (const [, codigo] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(codigo!), 'el código de la pantalla se puede leer');

  const r = await post(`/panel/${dueño.slug}/tarjeta`, { ...BASE, nombre: 'Café P.' }, dueño.cookie);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), `/panel/${dueño.slug}/tarjeta?listo=1`);
  const { rows } = await db.query('SELECT * FROM negocios WHERE id = $1', [dueño.id]);
  assert.equal(rows[0].tarjeta_nombre, 'Café P.');
  assert.equal(rows[0].color, '#1F4D3A');
  assert.deepEqual([rows[0].sello_icono, rows[0].sello_estilo, rows[0].franja_fondo, rows[0].codigo_tipo], ['hoja', 'timbres', 'aurora', 'qr']);
  assert.deepEqual([rows[0].tarjeta_movimiento, rows[0].tarjeta_brillo], ['viva', true]);
  assert.ok(rows[0].tarjeta_disenada_en, 'queda la hora del cambio');
  assert.match(await (await fetch(`${url}/panel/${dueño.slug}/tarjeta?listo=1`, { headers: { cookie: dueño.cookie } })).text(), /llega a los teléfonos/);
});

test('lo que no es una opción no se guarda: color raro, ícono inventado o textos largos', async () => {
  const antes = (await db.query('SELECT color, sello_icono, datos_local FROM negocios WHERE id = $1', [dueño.id])).rows[0];
  for (const malo of <Record<string, string>[]>[{ color: '#000;}</style><script>' }, { icono: 'calavera' }, { datos: 'x'.repeat(151) }, { nombre: 'n'.repeat(25) }, { codigo: 'nfc' }, { letra: 'comic-sans' }, { cabecera: 'gigante' }, { logo_zoom: '9' }, { logo_x: '2' }, { logo_relleno: 'rosado' }, { movimiento: 'loca' }]) {
    const r = await post(`/panel/${dueño.slug}/tarjeta`, { ...BASE, ...malo }, dueño.cookie);
    assert.equal(r.status, 400, JSON.stringify(malo));
    assert.ok(!(await r.text()).includes('#000;}'), 'lo escrito no se devuelve tal cual');
  }
  assert.deepEqual((await db.query('SELECT color, sello_icono, datos_local FROM negocios WHERE id = $1', [dueño.id])).rows[0], antes);
});

test('la vista previa muestra lo elegido sin guardarlo', async () => {
  const r = await post(`/panel/${dueño.slug}/tarjeta/vista`, { ...BASE, color: '#9E1B32', vista: 'premio' }, dueño.cookie);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, new RegExp(`--a3:${paleta('#9E1B32').fondo}`));
  assert.match(html, /Tu premio/);
  assert.match(html, /4271/);
  assert.equal((await db.query('SELECT color FROM negocios WHERE id = $1', [dueño.id])).rows[0].color, '#1F4D3A');
});

test('un cajero no personaliza la tarjeta', async () => {
  const inv = await post(`/panel/${dueño.slug}/equipo/invitar`, { nombre: 'Camila', correo: 'camila@tarjeta.cl', rol: 'cajero' }, dueño.cookie);
  const token = (await inv.text()).match(/\/clave\/([A-Za-z0-9_-]+)/)![1]!;
  await post(`/clave/${token}`, { clave: 'caja-2026-ok', repite: 'caja-2026-ok' });
  const cookie = galleta(await post('/entrar', { correo: 'camila@tarjeta.cl', clave: 'caja-2026-ok' }));
  assert.equal((await fetch(`${url}/panel/${dueño.slug}/tarjeta`, { headers: { cookie } })).status, 403);
  assert.equal((await post(`/panel/${dueño.slug}/tarjeta`, BASE, cookie)).status, 403);
});

test('el logo: solo PNG o JPG de verdad, se guarda, se ve y se quita', async () => {
  const subir = (cuerpo: Buffer, tipo: string) => fetch(`${url}/panel/${dueño.slug}/tarjeta/logo`, { method: 'POST', headers: { cookie: dueño.cookie, 'content-type': tipo }, body: new Uint8Array(cuerpo) });
  assert.equal((await subir(Buffer.from('<svg onload=alert(1)>'), 'image/png')).status, 400, 'no basta con decir que es PNG');
  assert.equal((await subir(Buffer.concat([PNG.subarray(0, 8), Buffer.from('basura')]), 'image/png')).status, 400, 'una imagen rota no entra');
  const antes = (await db.query('SELECT tarjeta_disenada_en FROM negocios WHERE id = $1', [dueño.id])).rows[0].tarjeta_disenada_en;
  assert.equal((await subir(PNG, 'image/png')).status, 204);
  assert.equal((await db.query('SELECT tipo FROM logos_negocio WHERE negocio_id = $1', [dueño.id])).rows[0].tipo, 'image/png');
  assert.ok((await db.query('SELECT tarjeta_disenada_en FROM negocios WHERE id = $1', [dueño.id])).rows[0].tarjeta_disenada_en > antes, 'el logo nuevo también se reparte');
  assert.equal((await fetch(`${url}/panel/${dueño.slug}/tarjeta/logo.img`, { headers: { cookie: dueño.cookie } })).headers.get('content-type'), 'image/png');
  assert.equal((await post(`/panel/${dueño.slug}/tarjeta/logo/quitar`, {}, dueño.cookie)).status, 303);
  assert.equal((await db.query('SELECT count(*)::int n FROM logos_negocio WHERE negocio_id = $1', [dueño.id])).rows[0].n, 0);
});

test('otro local no ve el logo ajeno', async () => {
  await db.query(`INSERT INTO logos_negocio (negocio_id, imagen, tipo) VALUES ($1, $2, 'image/png')`, [dueño.id, PNG]);
  const otro = await registrar('Otro Local', 'otro@tarjeta.cl');
  const { rows } = await comoNegocio(otro.id, () => pool.query('SELECT negocio_id FROM logos_negocio'));
  assert.equal(rows.length, 0);
  await db.query('DELETE FROM logos_negocio');
});

test('Apple lleva el color, la franja, el logo y el código que eligió el local', async () => {
  const c = await cliente(dueño.id);
  const t = (await comoNegocio(dueño.id, () => tarjetaPorId(c.id)))!;
  const p = paleta('#1F4D3A');
  const pase = definicionPase(t) as any;
  assert.equal(pase.organizationName, 'Café P.');
  // El fondo de Apple es el tono central de la aurora: la wallet y la web se ven de la misma familia.
  assert.equal(pase.backgroundColor, `rgb(${[1, 3, 5].map((i) => parseInt(p.fondo.slice(i, i + 2), 16)).join(',')})`);
  assert.equal(pase.foregroundColor, 'rgb(255,255,255)');
  assert.ok(p.etiqueta.startsWith('#'));
  assert.equal(pase.barcodes[0].format, 'PKBarcodeFormatQR');
  assert.equal(pase.barcodes[0].altText, `${c.codigo.slice(0, 3)} ${c.codigo.slice(3)}`);
  assert.deepEqual(pase.storeCard.primaryFields, [], 'lo juntado va dibujado en la franja, igual que en Google');
  assert.ok(pase.storeCard.backFields.some((f: any) => f.key === 'local' && f.value === 'Barros Arana 845, Concepción'));
  assert.ok(pase.storeCard.backFields.some((f: any) => f.key === 'como' && /con 8 te llevas Café gratis/.test(f.value)));

  // El pase firmado trae las imágenes en tres tamaños.
  const dir = mkdtempSync(join(tmpdir(), 'wallet-'));
  const ruta = (n: string) => join(dir, n);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', ruta('k.pem'), '-out', ruta('c.pem'), '-days', '1', '-subj', '/CN=p'], { stdio: 'ignore' });
  Object.assign(process.env, { APPLE_PASS_TYPE_ID: 'pass.cl.p', APPLE_TEAM_ID: 'ABCDE12345', APPLE_CERT_PATH: ruta('c.pem'), APPLE_KEY_PATH: ruta('k.pem'), APPLE_WWDR_PATH: ruta('c.pem') });
  try {
    const r = await fetch(`${url}/tarjeta/${c.token_wallet}/apple.pkpass`);
    assert.equal(r.status, 200);
    writeFileSync(ruta('t.pkpass'), Buffer.from(await r.arrayBuffer()));
    const archivos = execFileSync('unzip', ['-Z1', ruta('t.pkpass')], { encoding: 'utf8' }).split('\n');
    for (const a of ['strip.png', 'strip@2x.png', 'strip@3x.png', 'logo@3x.png', 'icon@2x.png']) assert.ok(archivos.includes(a), a);
  } finally {
    for (const k of ['APPLE_PASS_TYPE_ID', 'APPLE_TEAM_ID', 'APPLE_CERT_PATH', 'APPLE_KEY_PATH', 'APPLE_WWDR_PATH']) delete process.env[k];
  }

  // Sin código, el ID igual se ve: en la cabecera, o abajo cuando la cabecera muestra otra cosa.
  await db.query(`UPDATE negocios SET codigo_tipo = 'ninguno' WHERE id = $1`, [dueño.id]);
  await db.query(`INSERT INTO movimientos_sellos (cliente_id, programa_id, delta, motivo) SELECT $2, id, 7, 'inicial' FROM programas WHERE negocio_id = $1`, [dueño.id, c.id]);
  const sinCodigo = definicionPase((await comoNegocio(dueño.id, () => tarjetaPorId(c.id)))!) as any;
  assert.equal(sinCodigo.barcodes, undefined);
  assert.deepEqual(sinCodigo.storeCard.headerFields.map((f: any) => [f.label, f.value]), [['Sellos', '7 de 8']]);
  assert.deepEqual(sinCodigo.storeCard.secondaryFields.map((f: any) => f.key), ['nombre', 'premio']);
  assert.equal(sinCodigo.storeCard.auxiliaryFields[0].label, 'ID');
  await db.query(`UPDATE negocios SET codigo_tipo = 'qr' WHERE id = $1`, [dueño.id]);
});

test('Google usa una franja pública sin datos del cliente, con la versión del diseño', async () => {
  const c = await cliente(dueño.id);
  const t = (await comoNegocio(dueño.id, () => tarjetaPorId(c.id)))!;
  const objeto = objetoGoogle(t) as any;
  const uri: string = objeto.heroImage.sourceUri.uri;
  assert.match(uri, new RegExp(`/franja/${dueño.slug}/s0-8\\.png\\?v=\\w+$`));
  assert.doesNotMatch(uri, new RegExp(c.token_wallet));
  assert.equal(objeto.barcode.type, 'QR_CODE');
  assert.deepEqual([objeto.accountName, objeto.loyaltyPoints.label, objeto.loyaltyPoints.balance.string], [t.nombre, 'Premio', 'Café gratis'], 'los mismos datos que Apple');
  const r = await fetch(`${url}/franja/${dueño.slug}/s3-8.png`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/png');
  // El premio listo: la franja escribe el premio del programa, y solo de un programa de este local.
  const programa = (await db.query('SELECT id FROM programas WHERE negocio_id = $1 LIMIT 1', [dueño.id])).rows[0].id;
  assert.equal((await fetch(`${url}/franja/${dueño.slug}/premio-${programa}.png`)).status, 200);
  const otroLocal = await registrar('Local Franja', 'franja@tarjeta.cl');
  assert.equal((await fetch(`${url}/franja/${otroLocal.slug}/premio-${programa}.png`)).status, 404);
  for (const malo of ['s9-8', 's1-99', 'nada', 's-1-8', 'premio']) assert.equal((await fetch(`${url}/franja/${dueño.slug}/${malo}.png`)).status, 404, malo);
  assert.equal((await fetch(`${url}/franja/no-existe/s1-8.png`)).status, 404);
  assert.equal((await fetch(`${url}/logo/${dueño.slug}.png`)).headers.get('content-type'), 'image/png');
});

test('la página de la tarjeta usa el color y el nombre del local', async () => {
  const c = await cliente(dueño.id);
  const html = await (await fetch(`${url}/tarjeta/${c.token_wallet}`)).text();
  assert.match(html, new RegExp(`--a3:${paleta('#1F4D3A').fondo}`));
  assert.match(html, /Café P\./);
  const nuevo = await cliente(dueño.id, false);
  assert.match(await (await fetch(`${url}/tarjeta/${nuevo.token_wallet}`)).text(), /2 \/ 8|2<small> \/ 8/, 'al aceptar se ven los sellos de regalo');
});

test('el diseño nuevo se reparte una vez a quienes aceptaron, y otra vez si vuelve a cambiar', async () => {
  const otro = await registrar('Local Reparto', 'reparto@tarjeta.cl');
  await cliente(otro.id); await cliente(otro.id); await cliente(otro.id, false);
  assert.equal(await repartirDiseno(otro.id), 0, 'sin cambios no reparte');
  await post(`/panel/${otro.slug}/tarjeta`, BASE, otro.cookie);
  assert.equal(await repartirDiseno(otro.id), 2);
  assert.equal(await repartirDiseno(otro.id), 0, 'ya repartido');
  await post(`/panel/${otro.slug}/tarjeta`, { ...BASE, color: '#151515' }, otro.cookie);
  assert.equal(await repartirDiseno(otro.id), 2);
});

test('la tarjeta aurora: sale de cualquier color, se mueve en la web y llega quieta a la wallet', async () => {
  const r = await post(`/panel/${dueño.slug}/tarjeta`, { ...BASE, color: '#4A2C1D', movimiento: 'quieta' }, dueño.cookie);
  assert.equal(r.status, 303);
  const fila = (await db.query('SELECT franja_fondo, tarjeta_movimiento, tarjeta_brillo FROM negocios WHERE id = $1', [dueño.id])).rows[0];
  assert.deepEqual(fila, { franja_fondo: 'aurora', tarjeta_movimiento: 'quieta', tarjeta_brillo: true });

  const tonos = coloresAurora('#4A2C1D');
  assert.equal(new Set(tonos).size, 5, 'cinco tonos distintos repartidos alrededor del color del local');
  assert.notDeepEqual(coloresAurora('#1F4D3A'), tonos, 'otro color, otra aurora');
  assert.equal(new Set(coloresAurora('#777777')).size, 5, 'un gris también tiene aurora');
  // Cada color cae en su registro: los claros van en pastel con letra oscura; los oscuros y los del medio, con letra blanca.
  assert.equal(aurora('#EFE4D2').texto, '#1B1B1B');
  assert.equal(aurora('#151515').texto, '#FFFFFF');
  assert.equal(aurora('#5B2A86').texto, '#FFFFFF');
  assert.equal(paleta('#EFE4D2').texto, '#1B1B1B', 'la wallet usa la misma letra que la web');

  const d = { nombre: 'Café', color: '#4A2C1D', icono: 'taza', estilo: 'circulos', fondo: 'aurora', codigo: 'qr', datos: null, logo: null, cabecera: 'nombre', letra: 'manrope', negrita: true, mayusculas: false, encuadre: { zoom: null, x: 0.5, y: 0.5 }, relleno: 'blanco', movimiento: 'viva', brillo: true } as const;
  const momento = { tipo: 'sellos', llenos: 3, meta: 8, premio: 'Café gratis' } as const;
  const html = tarjetaHtml(d, { cliente: 'Ana', codigo: '482913', momento });
  assert.match(html, /class="lgt au mov-viva"/);
  assert.match(html, new RegExp(`--a1:${tonos[0]}`));
  assert.equal([...html.matchAll(/<i class="si">/g)].length, 3, 'tres sellos llenos');
  for (const parte of ['lgt-cab', 'lgt-franja', 'lgt-campos', 'lgt-cod']) assert.match(html, new RegExp(`class="${parte}`), `el editor encuentra la zona ${parte}`);
  assert.match(html, /class="qr-p"/, 'el QR va de puntos');
  assert.match(html, /aria-label="LoyalGrowth"/, 'el símbolo de LoyalGrowth abajo a la derecha');
  assert.match(tarjetaHtml({ ...d, brillo: false }, { cliente: 'Ana', codigo: '482913', momento }), /sin-brillo/);
  // El código es opcional: barras finas en la tinta del local, o sin código con el ID en grande.
  const barras = tarjetaHtml({ ...d, codigo: 'barras' }, { cliente: 'Ana', codigo: '482913', momento });
  assert.match(barras, /class="placa barras"/);
  assert.doesNotMatch(barras, /qr-p/);
  const sin = tarjetaHtml({ ...d, codigo: 'ninguno' }, { cliente: 'Ana', codigo: '482913', momento });
  assert.match(sin, /au-id grande/);
  assert.doesNotMatch(sin, /placa/);

  // En la wallet la franja lleva la aurora quieta; el brillo, solo si el local lo dejó prendido.
  const wallet = franjaSvg(d, momento);
  assert.match(wallet, /linearGradient/);
  assert.doesNotMatch(wallet, /animation/);
  assert.equal([...franjaSvg({ ...d, brillo: false }, momento).matchAll(/linearGradient id/g)].length, 1);
  // La vista de Apple y la de Google en el editor: fondo liso y el código cuadrado de la wallet.
  assert.match(tarjetaWalletHtml(d, { cliente: 'Ana', codigo: '482913', momento }, 'apple'), /class="lgt wl"[^]*class="qr"/);
  assert.match(tarjetaWalletHtml(d, { cliente: 'Ana', codigo: '482913', momento }, 'google'), /class="lgt wl gg"/);
  const vistaApple = await (await post(`/panel/${dueño.slug}/tarjeta/vista`, { ...BASE, canal: 'apple' }, dueño.cookie)).json() as any;
  assert.match(vistaApple.carta, /class="lgt wl"/);

  const pagina = await (await fetch(`${url}/panel/${dueño.slug}/tarjeta`, { headers: { cookie: dueño.cookie } })).text();
  assert.match(pagina, /name="movimiento" value="quieta" checked/);
  assert.match(pagina, /name="brillo" value="si" role="switch" checked/);
  assert.match(pagina, /Guardar y mandar a los teléfonos/);
  assert.match(pagina, /name="fondo" value="aurora" checked/);
  await post(`/panel/${dueño.slug}/tarjeta`, BASE, dueño.cookie);
});

test('el color sólido: el color del local tal cual, con la misma textura, y la wallet lo recibe igual', async () => {
  assert.equal((await post(`/panel/${dueño.slug}/tarjeta`, { ...BASE, color: '#1D3FAF', fondo: 'liso' }, dueño.cookie)).status, 303);
  assert.equal((await db.query('SELECT franja_fondo FROM negocios WHERE id = $1', [dueño.id])).rows[0].franja_fondo, 'liso');
  assert.equal((await post(`/panel/${dueño.slug}/tarjeta`, { ...BASE, fondo: 'patron' }, dueño.cookie)).status, 400, 'solo aurora o sólido');

  const solido = aurora('#1D3FAF', true);
  assert.equal(solido.tonos[2], '#1D3FAF', 'el tono del centro es el color del local, sin cambiarlo');
  assert.equal(paleta('#1D3FAF', true).fondo, '#1D3FAF', 'Apple y Google usan el mismo color');
  assert.equal(aurora('#F5C518', true).texto, '#1B1B1B', 'sobre un color claro la letra va oscura');
  const d = { nombre: 'Café', color: '#1D3FAF', icono: 'taza', estilo: 'circulos', fondo: 'liso', codigo: 'qr', datos: null, logo: null, cabecera: 'nombre', letra: 'manrope', negrita: true, mayusculas: false, encuadre: { zoom: null, x: 0.5, y: 0.5 }, relleno: 'blanco', movimiento: 'suave', brillo: true } as const;
  const html = tarjetaHtml(d, { cliente: 'Ana', codigo: '482913', momento: { tipo: 'sellos', llenos: 2, meta: 8, premio: 'Café gratis' } });
  assert.match(html, /--a3:#1D3FAF/);
  assert.match(html, /class="au-luz"/, 'la misma textura de la aurora');
  const pagina = await (await fetch(`${url}/panel/${dueño.slug}/tarjeta`, { headers: { cookie: dueño.cookie } })).text();
  assert.match(pagina, /class="ed solido"/);
  await post(`/panel/${dueño.slug}/tarjeta`, BASE, dueño.cookie);
});

test('el código de barras es Code 128 bien armado', () => {
  // 482913 en juego C: inicio 105, pares 48 29 13, control (105 + 48 + 58 + 39) % 103 = 44, fin.
  const svg = barrasSvg('482913');
  assert.equal([...svg.matchAll(/<rect /g)].length, 5 * 3 + 4, 'tres barras por símbolo y cuatro en el fin');
  assert.match(svg, /viewBox="0 0 (\d+) 46"/);
  const total = Number(svg.match(/viewBox="0 0 (\d+) 46"/)![1]);
  assert.equal(total, 20 + 11 * 5 + 13, 'inicio, tres pares, control y fin, con márgenes de 10');
});

test('la cabecera: el nombre cabe en una línea o en dos, y el logo no se deforma ni se corta', async () => {
  const { cabeceraSvg } = await import('../src/marca/diseno.js');
  const base = { nombre: 'Café', color: '#4A2C1D', icono: 'taza', estilo: 'circulos', fondo: 'aurora', codigo: 'barras', datos: null, logo: null, cabecera: 'logo_nombre', letra: 'playfair', negrita: true, mayusculas: false, encuadre: { zoom: null, x: 0.5, y: 0.5 }, relleno: 'blanco', movimiento: 'suave', brillo: true } as const;
  const lineas = (svg: string) => [...svg.matchAll(/<text /g)].length;
  const tamaño = (svg: string) => Number(svg.match(/font-size="([\d.]+)"/)![1]);
  const corto = cabeceraSvg({ ...base });
  assert.equal(lineas(corto), 1);
  assert.match(corto, /font-family="Playfair Display" font-weight="800"/);
  assert.ok(tamaño(corto) <= 26 && tamaño(corto) > 20, 'un nombre corto va grande');
  const largo = cabeceraSvg({ ...base, nombre: 'Panadería y Pastelería La Esperanza' });
  assert.equal(lineas(largo), 2, 'un nombre largo pasa a dos líneas antes de quedar ilegible');
  assert.ok(tamaño(largo) >= 9);
  assert.match(cabeceraSvg({ ...base, mayusculas: true }), />CAFÉ</);
  // Un logo de 400 x 100 va en el cuadrado de 44: entero a la vista mide 44 x 11; con zoom 1 cubre el cuadrado (176 x 44).
  const ihdr = Buffer.alloc(33); ihdr.write('\x89PNG\r\n\x1a\n', 0, 'latin1'); ihdr.writeUInt32BE(13, 8); ihdr.write('IHDR', 12); ihdr.writeUInt32BE(400, 16); ihdr.writeUInt32BE(100, 20);
  const logo = `data:image/png;base64,${ihdr.toString('base64')}`;
  assert.match(cabeceraSvg({ ...base, logo }), /<image [^>]*width="44.00" height="11.00"/);
  const lleno = cabeceraSvg({ ...base, logo, encuadre: { zoom: 1, x: 0, y: 0.5 } });
  assert.match(lleno, /<image [^>]*x="0.00" y="3.00" width="176.00" height="44.00"/, 'pegado a la izquierda, sin dejar borde vacío');
  assert.equal(lineas(lleno), 1, 'el nombre va al lado');
  const { encuadrar } = await import('../src/marca/diseno.js');
  assert.equal(encuadrar({ ancho: 400, alto: 100 }, { zoom: 1, x: 0.9, y: 0.5 }, 44).x, 44 - 176, 'el centro no deja ver más allá del borde');
  assert.equal(encuadrar({ ancho: 400, alto: 100 }, { zoom: 9, x: 0.5, y: 0.5 }, 44).zoom, 4, 'el zoom tiene tope');
  // Solo el logo: entero y ancho en los 160 x 50, sin nombre. Con relleno blanco lleva una placa detrás.
  const ancho = cabeceraSvg({ ...base, logo, cabecera: 'logo', relleno: 'tarjeta' });
  assert.match(ancho, /<image [^>]*x="0" y="5.00" width="160.00" height="40.00"/);
  assert.equal(lineas(ancho), 0);
  const conPlaca = cabeceraSvg({ ...base, logo, cabecera: 'logo', relleno: 'blanco' });
  assert.match(conPlaca, /<rect [^>]*fill="#FFFFFF"\/><image [^>]*x="6" y="[\d.]+" width="148.00" height="37.00"/);
  // Sin logo, aunque pida solo el logo, va el nombre.
  assert.equal(lineas(cabeceraSvg({ ...base, cabecera: 'logo' })), 1);
  // Solo el nombre: aunque haya logo, no se dibuja.
  assert.equal(lineas(cabeceraSvg({ ...base, logo, cabecera: 'nombre' })), 1);
  assert.doesNotMatch(cabeceraSvg({ ...base, logo, cabecera: 'nombre' }), /<image/);
});

test('Apple y Google reciben la cabecera como imagen, con el nombre ya dibujado', async () => {
  await post(`/panel/${dueño.slug}/tarjeta`, { ...BASE, letra: 'pacifico', mayusculas: 'si' }, dueño.cookie);
  const n = (await db.query('SELECT tarjeta_letra, tarjeta_negrita, tarjeta_mayusculas FROM negocios WHERE id = $1', [dueño.id])).rows[0];
  assert.deepEqual(n, { tarjeta_letra: 'pacifico', tarjeta_negrita: true, tarjeta_mayusculas: true });
  const c = await cliente(dueño.id);
  const t = (await comoNegocio(dueño.id, () => tarjetaPorId(c.id)))!;
  assert.equal((definicionPase(t) as any).logoText, undefined, 'el nombre no se repite en la letra del teléfono');
  const { claseGoogle } = await import('../src/wallet/google.js');
  assert.match((claseGoogle(t) as any).wideProgramLogo.sourceUri.uri, new RegExp(`/cabecera/${dueño.slug}\\.png\\?v=\\w+$`));
  const r = await fetch(`${url}/cabecera/${dueño.slug}.png?v=1`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/png');
  const imagen = Buffer.from(await r.arrayBuffer());
  assert.equal(imagen.readUInt32BE(16), 1280, 'Google pide 1280 de ancho');
  assert.equal((await fetch(`${url}/cabecera/no-existe.png`)).status, 404);
});

test('el encuadre se guarda, y un logo nuevo parte entero a la vista', async () => {
  await post(`/panel/${dueño.slug}/tarjeta`, { ...BASE, logo_zoom: '1.5', logo_x: '0.3', logo_y: '0.6', logo_relleno: 'tarjeta' }, dueño.cookie);
  const leer = async () => (await db.query('SELECT logo_zoom, logo_x, logo_y, logo_relleno FROM negocios WHERE id = $1', [dueño.id])).rows[0];
  assert.deepEqual(await leer(), { logo_zoom: 1.5, logo_x: 0.3, logo_y: 0.6, logo_relleno: 'tarjeta' });
  const r = await fetch(`${url}/panel/${dueño.slug}/tarjeta/logo`, { method: 'POST', headers: { cookie: dueño.cookie, 'content-type': 'image/png' }, body: new Uint8Array(PNG) });
  assert.equal(r.status, 204);
  assert.deepEqual(await leer(), { logo_zoom: null, logo_x: 0.5, logo_y: 0.5, logo_relleno: 'tarjeta' });
  const img = await fetch(`${url}/panel/${dueño.slug}/tarjeta/logo.img`, { headers: { cookie: dueño.cookie } });
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await img.arrayBuffer()).length, PNG.length);
  await post(`/panel/${dueño.slug}/tarjeta/logo/quitar`, {}, dueño.cookie);
  assert.equal((await fetch(`${url}/panel/${dueño.slug}/tarjeta/logo.img`, { headers: { cookie: dueño.cookie } })).status, 404);
});

test('las animaciones que dependen del servidor: estampar, recién guardado y descartar', async () => {
  const conAnimar = await (await post(`/panel/${dueño.slug}/tarjeta/vista`, { ...BASE, estilo: 'circulos', vista: 'juntando', animar: '1' }, dueño.cookie)).json() as any;
  const sinAnimar = await (await post(`/panel/${dueño.slug}/tarjeta/vista`, { ...BASE, estilo: 'circulos', vista: 'juntando' }, dueño.cookie)).json() as any;
  assert.match(conAnimar.carta, /lgt-estampa/, 'al cambiar el ícono o el estilo, los sellos se vuelven a estampar');
  assert.doesNotMatch(sinAnimar.carta, /lgt-estampa/);
  const ver = (q: string) => fetch(`${url}/panel/${dueño.slug}/tarjeta${q}`, { headers: { cookie: dueño.cookie } }).then((r) => r.text());
  assert.match(await ver('?listo=1'), /class="ed"[^>]*data-guardado/);
  const descartado = await ver('?descartado=1');
  assert.match(descartado, /Volviste a lo guardado/);
  assert.doesNotMatch(descartado, /class="ed"[^>]*data-guardado/);
});
