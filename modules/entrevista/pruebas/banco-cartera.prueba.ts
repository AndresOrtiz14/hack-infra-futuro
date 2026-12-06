// Pruebas sin red de la cartera del Banco Simulado: login del banco, mes cargado, detalle por cliente y alertas.
// Todo inventado. Correr: npm run probar
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { crearServidor } from '../src/servidor.ts';
import { olvidarBanco } from '../src/banco.ts';
import { olvidarCartera } from '../src/banco-cartera.ts';

let servidor: Server;
let base = '';
before(async () => {
  process.env.USE_MOCKS = '1';
  process.env.BANCO_CODIGO_DEMO = 'codigo-de-prueba';
  servidor = crearServidor();
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
after(() => {
  servidor.close();
  delete process.env.BANCO_CODIGO_DEMO;
});
beforeEach(() => {
  olvidarBanco();
  olvidarCartera();
});

const pedir = async (ruta: string, metodo = 'GET', token?: string, cuerpo?: unknown) => {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(`${base}${ruta}`, { method: metodo, headers, ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }) });
  return { status: r.status, body: (await r.json().catch(() => null)) as any };
};
async function entrar(): Promise<string> {
  const r = await pedir('/api/banco/entrar', 'POST', undefined, { correo: 'analista@bancocordillera.cl', codigo: 'codigo-de-prueba' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.token;
}

describe('banco: cartera', () => {
  test('sin token todo da 401', async () => {
    for (const [ruta, metodo] of [['/api/banco/cartera', 'GET'], ['/api/banco/cartera/CL-01', 'GET'], ['/api/banco/cartera/cargar', 'POST'], ['/api/banco/cartera/reiniciar', 'POST']]) {
      assert.equal((await pedir(ruta, metodo)).status, 401, ruta);
    }
  });

  test('la cartera parte en 2026-10, con 8 clientes y nada después', async () => {
    const t = await entrar();
    const r = await pedir('/api/banco/cartera', 'GET', t);
    assert.equal(r.status, 200);
    assert.equal(r.body.banco, 'Banco Simulado');
    assert.equal(r.body.mesCargado, '2026-10');
    assert.equal(r.body.siguiente, '2026-11');
    assert.equal(r.body.clientes.length, 8);
    assert.equal(r.body.resumen.mes, '2026-10');
    assert.equal(r.body.resumen.clientes, 8);
    assert.equal(r.body.resumen.neto, r.body.resumen.ingresos - r.body.resumen.egresos);
    assert.equal(r.body.resumen.ingresos, r.body.clientes.reduce((s: number, c: any) => s + c.ingresos, 0));
    assert.equal(r.body.serie.length, 12);
    assert.equal(r.body.serie[11].mes, '2026-10');
    assert.equal(r.body.serie[0].mes, '2025-11');
    assert.ok(!JSON.stringify({ ...r.body, siguiente: null }).includes('2026-11'), 'no debe asomar noviembre');
    assert.equal(r.body.clientes.filter((c: any) => c.alerta).length, r.body.resumen.enAlerta);
    assert.ok(r.body.resumen.enAlerta >= 3);
  });

  test('cargar pasa a 2026-11 y después da 409; reiniciar vuelve atrás', async () => {
    const t = await entrar();
    const c = await pedir('/api/banco/cartera/cargar', 'POST', t);
    assert.equal(c.status, 200);
    assert.deepEqual(c.body, { mesCargado: '2026-11', siguiente: null });
    const r = await pedir('/api/banco/cartera', 'GET', t);
    assert.equal(r.body.mesCargado, '2026-11');
    assert.equal(r.body.siguiente, null);
    assert.equal(r.body.serie[11].mes, '2026-11');
    const otra = await pedir('/api/banco/cartera/cargar', 'POST', t);
    assert.equal(otra.status, 409);
    assert.ok(otra.body.error);
    const v = await pedir('/api/banco/cartera/reiniciar', 'POST', t);
    assert.deepEqual(v.body, { mesCargado: '2026-10', siguiente: '2026-11' });
    assert.equal((await pedir('/api/banco/cartera', 'GET', t)).body.mesCargado, '2026-10');
  });

  test('un cliente que no existe da 404', async () => {
    const t = await entrar();
    const r = await pedir('/api/banco/cartera/CL-99', 'GET', t);
    assert.equal(r.status, 404);
    assert.ok(r.body.error);
  });

  test('el detalle trae hasta 12 meses que terminan en el mes cargado, y los movimientos de ese mes', async () => {
    const t = await entrar();
    for (const id of ['CL-01', 'CL-08']) {
      const r = await pedir(`/api/banco/cartera/${id}`, 'GET', t);
      assert.equal(r.status, 200);
      assert.equal(r.body.id, id);
      assert.ok(r.body.meses.length >= 1 && r.body.meses.length <= 12);
      assert.equal(r.body.meses[r.body.meses.length - 1].mes, '2026-10');
      assert.equal(r.body.categorias.mes, '2026-10');
      assert.ok(r.body.movimientos.every((m: any) => m.fecha.startsWith('2026-10')));
      const ing = r.body.movimientos.filter((m: any) => m.monto > 0).reduce((s: number, m: any) => s + m.monto, 0);
      assert.equal(ing, r.body.meses[r.body.meses.length - 1].ingresos);
      assert.equal(r.body.categorias.ingresos.reduce((s: number, c: any) => s + c.monto, 0), ing);
      assert.equal(typeof r.body.carpeta.cuadra, 'boolean');
      assert.ok(r.body.carpeta.nota.length > 5);
    }
    assert.equal((await pedir('/api/banco/cartera/CL-01', 'GET', t)).body.meses.length, 12);
    assert.equal((await pedir('/api/banco/cartera/CL-08', 'GET', t)).body.meses.length, 5, 'el cliente nuevo parte en 2026-06');
    await pedir('/api/banco/cartera/cargar', 'POST', t);
    const nov = await pedir('/api/banco/cartera/CL-01', 'GET', t);
    assert.equal(nov.body.meses[11].mes, '2026-11');
  });

  test('las alertas aparecen en los clientes pensados para eso y no en los sanos', async () => {
    const t = await entrar();
    const cartera = (await pedir('/api/banco/cartera', 'GET', t)).body;
    const alerta = (id: string) => cartera.clientes.find((c: any) => c.id === id).alerta;
    assert.equal(alerta('CL-05'), 'Egresos sobre ingresos 2 meses seguidos');
    assert.equal(alerta('CL-04'), 'Ingresos cayeron 20 % o más');
    assert.equal(alerta('CL-06'), 'Deposita mucho menos de lo que declara al SII');
    for (const id of ['CL-01', 'CL-02', 'CL-03', 'CL-07', 'CL-08']) assert.equal(alerta(id), null, id);
    const det = (await pedir('/api/banco/cartera/CL-05', 'GET', t)).body;
    assert.deepEqual(det.alertas, ['Egresos sobre ingresos 2 meses seguidos']);
    assert.equal((await pedir('/api/banco/cartera/CL-06', 'GET', t)).body.carpeta.cuadra, false);
    assert.equal((await pedir('/api/banco/cartera/CL-01', 'GET', t)).body.carpeta.cuadra, true);
    assert.equal(cartera.clientes.find((c: any) => c.id === 'CL-01').variacionIngresos !== null, true);
  });
});
