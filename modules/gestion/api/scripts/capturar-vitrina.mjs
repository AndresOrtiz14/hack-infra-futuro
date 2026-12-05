/**
 * LAS CAPTURAS DE LA VITRINA, SACADAS DEL SISTEMA DE VERDAD.
 *
 * Uso:
 *   node scripts/capturar-vitrina.mjs
 *
 * Necesita el backend en :3220 y el front en :5173, con el negocio "eltrago"
 * de la demo local (admin / la clave local).
 *
 * Por qué existe: la vitrina necesita imágenes del sistema andando, y una
 * captura sacada a mano envejece sola: cambia una pantalla y la foto queda
 * mintiendo. Este guion siembra un día creíble de minimarket (productos con
 * su precio real de góndola, stock, ventas de hoy) y fotografía las tres
 * pantallas que más venden, a doble resolución para que se vean nítidas en
 * cualquier pantalla. Cuando el producto cambie, se corre de nuevo y listo.
 *
 * Los datos son INVENTADOS pero VEROSÍMILES: precios de góndola chilenos,
 * marcas que existen, cantidades de un local chico. Una captura con "Producto
 * de prueba $123" vende menos que no poner nada.
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const API = 'http://localhost:3220/api';
const FRONT = 'http://localhost:5173';
const SALIDA = 'frontend/public/vitrina';
const CHROMIUM = join(
  homedir(),
  'Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
);

/** El nombre que muestra el encabezado. Coherente con los productos de abajo. */
const NOMBRE_VISIBLE = 'Minimarket El Sol';

/** La góndola de un minimarket chico, a precio de góndola. */
const PRODUCTOS = [
  { nombre: 'Marraqueta', precio: 2190, costo: 1300, codigo: 'PAN-MARRA', stock: 18 },
  { nombre: 'Leche entera Colun 1 L', precio: 1290, costo: 940, codigo: '7802920501123', stock: 36 },
  { nombre: 'Huevos color docena', precio: 3490, costo: 2600, codigo: 'HUEVOS-12', stock: 22 },
  { nombre: 'Cerveza Cristal lata 470 cc', precio: 1590, costo: 1050, codigo: '7802100011122', stock: 48 },
  { nombre: 'Vino Gato Negro 750 cc', precio: 3990, costo: 2800, codigo: '7804300120018', stock: 14 },
  { nombre: 'Detergente Omo 1 kg', precio: 4290, costo: 3200, codigo: '7702006544138', stock: 9 },
  { nombre: 'Azucar Iansa 1 kg', precio: 1490, costo: 1080, codigo: '7802910000123', stock: 25 },
  { nombre: 'Aceite Chef 900 cc', precio: 3290, costo: 2500, codigo: '7801930001121', stock: 12 },
  { nombre: 'Papel higienico Confort 4 un', precio: 2990, costo: 2100, codigo: '7806500403123', stock: 30 },
  { nombre: 'Bebida Sprite 1,5 L', precio: 1890, costo: 1250, codigo: '7801610001233', stock: 27 },
];

/** Las ventas de hoy: totales chicos y desparejos, como un día real. */
const VENTAS_DE_HOY = [
  ['Marraqueta', 'Leche entera Colun 1 L'],
  ['Cerveza Cristal lata 470 cc', 'Cerveza Cristal lata 470 cc', 'Bebida Sprite 1,5 L'],
  ['Huevos color docena'],
  ['Vino Gato Negro 750 cc', 'Marraqueta'],
  ['Azucar Iansa 1 kg', 'Aceite Chef 900 cc', 'Leche entera Colun 1 L'],
  ['Papel higienico Confort 4 un'],
  ['Marraqueta', 'Huevos color docena'],
];

async function pedir(ruta, opciones = {}, token, sucursal) {
  const respuesta = await fetch(`${API}${ruta}`, {
    ...opciones,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(sucursal ? { 'X-Sucursal': sucursal } : {}),
      ...(opciones.headers ?? {}),
    },
  });
  const cuerpo = await respuesta.json().catch(() => null);
  return { ok: respuesta.ok, status: respuesta.status, cuerpo };
}

async function sembrar() {
  const tenant = await pedir('/tenants/por-subdominio/eltrago');
  if (!tenant.ok) throw new Error('No existe el negocio local "eltrago". Levanta la demo primero.');
  const sesion = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Tenant': tenant.cuerpo.id },
    body: JSON.stringify({ username: 'admin', password: 'pruebaLocal2026' }),
  }).then((r) => r.json());
  const token = sesion.accessToken;
  if (!token) throw new Error('No se pudo iniciar sesión en la demo local.');

  const sucursales = await pedir('/sucursales', {}, token);
  const sucursal = sucursales.cuerpo[0].id;

  // Los productos: si el código ya existe, la góndola ya está sembrada.
  for (const p of PRODUCTOS) {
    await pedir(
      '/productos',
      { method: 'POST', body: JSON.stringify({ nombre: p.nombre, precio: p.precio, costo: p.costo, tasaIva: '19', codigo: p.codigo }) },
      token,
    );
  }
  const listado = await pedir('/productos?limit=100', {}, token);
  const productos = Array.isArray(listado.cuerpo) ? listado.cuerpo : (listado.cuerpo.items ?? []);
  const porNombre = new Map(productos.map((p) => [p.nombre, p]));

  // El stock: la entrada es idempotente a ojo (si ya hay, no se duplica).
  for (const p of PRODUCTOS) {
    const guardado = porNombre.get(p.nombre);
    if (!guardado) continue;
    const stock = await pedir(`/inventario/stock/${guardado.id}`, {}, token, sucursal);
    if ((stock.cuerpo?.cantidad ?? 0) > 0) continue;
    await pedir(
      `/inventario/stock/${guardado.id}/entrada`,
      { method: 'POST', body: JSON.stringify({ cantidad: p.stock, motivo: 'compra' }) },
      token,
      sucursal,
    );
  }

  // Las ventas de hoy, contra el consumidor final.
  const consumidor = await pedir('/clientes/consumidor-final', { method: 'POST', body: '{}' }, token);
  const clienteId = consumidor.cuerpo.id;
  const ventasHoy = await pedir('/ventas?limit=1', {}, token, sucursal);
  const yaHay = (ventasHoy.cuerpo?.total ?? ventasHoy.cuerpo?.items?.length ?? 0) > 0;
  if (!yaHay) {
    for (const [i, nombres] of VENTAS_DE_HOY.entries()) {
      const lineas = nombres.map((n) => {
        const p = porNombre.get(n);
        return { productoId: p.id, descripcion: p.nombre, cantidad: 1, precioUnitarioBruto: p.precio, tasaIva: '19' };
      });
      const borrador = await pedir(
        '/ventas',
        {
          method: 'POST',
          body: JSON.stringify({
            tipoDocumento: 'boleta',
            clienteId,
            fecha: new Date().toISOString(),
            formaPago: 'contado',
            lineas,
            claveDeCobro: `captura-vitrina-${i}`,
          }),
        },
        token,
        sucursal,
      );
      if (borrador.ok) {
        const emitida = await pedir(`/ventas/${borrador.cuerpo.id}/emitir`, { method: 'POST', body: '{}' }, token, sucursal);
        if (!emitida.ok) console.log('venta no emitida:', emitida.status, JSON.stringify(emitida.cuerpo).slice(0, 160));
      } else {
        console.log('borrador fallo:', borrador.status, JSON.stringify(borrador.cuerpo).slice(0, 160));
      }
    }
  }
  return { token, refresh: sesion.refreshToken, sucursal };
}

async function capturar({ token, refresh, sucursal }) {
  mkdirSync(SALIDA, { recursive: true });
  const navegador = await puppeteer.launch({ executablePath: CHROMIUM, headless: 'new' });
  const pagina = await navegador.newPage();
  // Doble densidad: la imagen se muestra a la mitad de su tamaño y se ve
  // nítida también en pantallas retina.
  await pagina.setViewport({ width: 1280, height: 832, deviceScaleFactor: 2 });

  await pagina.goto(`${FRONT}/login`, { waitUntil: 'networkidle0' });
  await pagina.evaluate(
    (t, r, nombre, suc) => {
      localStorage.setItem('gestio.accessToken', t);
      localStorage.setItem('gestio.refreshToken', r);
      // El encabezado muestra este valor tal cual: con el nombre del negocio
      // la captura se lee como un local de verdad y no como una sesión de dev.
      localStorage.setItem('gestio.tenant', nombre);
      localStorage.setItem('gestio.sucursal', suc);
    },
    token,
    refresh,
    NOMBRE_VISIBLE,
    sucursal,
  );

  const espera = (ms) => new Promise((r) => setTimeout(r, ms));

  // EL MOSTRADOR, con una venta a medio cobrar: es la pantalla que el
  // comerciante va a mirar ocho horas al día, con productos arriba del carro.
  await pagina.goto(`${FRONT}/pos`, { waitUntil: 'networkidle0' });
  await espera(700);
  for (const busqueda of ['marraqueta', 'cerveza', 'leche']) {
    await pagina.click('input[placeholder^="Busca"]', { clickCount: 3 });
    await pagina.type('input[placeholder^="Busca"]', busqueda, { delay: 15 });
    await pagina.waitForSelector('.anim-flotante button', { timeout: 4000 });
    await pagina.click('.anim-flotante button');
    await espera(250);
  }
  await espera(400);
  await pagina.screenshot({ path: `${SALIDA}/mostrador.png` });

  // EL RESUMEN, con el día andando: ventas, boletas y saldo.
  await pagina.goto(`${FRONT}/`, { waitUntil: 'networkidle0' });
  await espera(900);
  await pagina.screenshot({ path: `${SALIDA}/resumen.png` });

  // EL STOCK, con plata en el estante: es el "saber qué te queda" hecho pantalla.
  await pagina.goto(`${FRONT}/inventario`, { waitUntil: 'networkidle0' });
  await espera(900);
  await pagina.screenshot({ path: `${SALIDA}/stock.png` });

  await navegador.close();
}

const sesion = await sembrar();
await capturar(sesion);
console.log('Capturas listas en', SALIDA);
