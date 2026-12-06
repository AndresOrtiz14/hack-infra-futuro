// El Fapro simulado contra el adaptador de verdad (fapro.ts): con FAPRO_BASE_URL apuntando al simulador, cada
// función lee lo mismo que leería de api.fapro.app, y las ventas del SII cuadran con las de HiGestio.
// Correr: npm run probar
import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo, Server } from 'node:net';
import { conModos, fapro } from '../src/index.ts';
import { atenderFaproSimulado, reiniciarFaproSimulado } from '../src/fapro-simulado.ts';
import { HASTA, NEGOCIOS_DE_PRUEBA, dv } from '../src/negocios-de-prueba.ts';

let servidor: Server;
const ENTORNO = ['FAPRO_BASE_URL', 'FAPRO_EMAIL', 'FAPRO_PASSWORD', 'FAPRO_SIMULADO_CLAVE_SII', 'FAPRO_SIMULADO_DEMORA_MS', 'USE_MOCKS', 'MODO_FAPRO'];
const antes = Object.fromEntries(ENTORNO.map((v) => [v, process.env[v]]));
const real = <T>(hacer: () => Promise<T>) => conModos({ modos: { fapro: 'real' }, sinRespaldo: true }, hacer);

before(async () => {
  servidor = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!(await atenderFaproSimulado(req, res, url))) res.writeHead(404).end();
  });
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  process.env.FAPRO_BASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/fapro-simulado`;
  process.env.FAPRO_EMAIL = 'prueba@example.com';
  process.env.FAPRO_PASSWORD = 'cualquiera';
  process.env.FAPRO_SIMULADO_DEMORA_MS = '0';
  delete process.env.FAPRO_SIMULADO_CLAVE_SII;
});
after(() => {
  servidor.close();
  for (const [v, valor] of Object.entries(antes)) {
    if (valor === undefined) delete process.env[v];
    else process.env[v] = valor;
  }
});
afterEach(() => {
  reiniciarFaproSimulado();
  fapro.olvidarSesion();
  process.env.FAPRO_SIMULADO_DEMORA_MS = '0';
  delete process.env.FAPRO_SIMULADO_CLAVE_SII;
});

describe('negocios de prueba', () => {
  test('los RUT tienen dígito verificador válido y no se repiten', () => {
    const ruts = NEGOCIOS_DE_PRUEBA.flatMap((n) => [n.rut, ...n.socios.map((s) => s.rut), ...n.clientesFactura.map((c) => c.rut)]);
    for (const r of ruts) assert.equal(r.split('-')[1], dv(Number(r.split('-')[0])), r);
    assert.equal(new Set(ruts).size, ruts.length);
  });

  test('cada negocio tiene al menos 12 meses cerrados en HiGestio, hasta el último mes cerrado', () => {
    for (const n of NEGOCIOS_DE_PRUEBA) {
      const h = n.meses.filter((m) => m.enHiGestio);
      assert.ok(h.length >= 12, n.subdominio);
      assert.equal(h.at(-1)!.mes, HASTA);
    }
  });
});

describe('Fapro simulado con el adaptador de verdad', () => {
  const n = NEGOCIOS_DE_PRUEBA[0];

  test('entra con la cuenta y vincula con la Clave SII; una clave mala responde como Fapro', async () => {
    const cuenta = await real(() => fapro.probarCuenta());
    assert.equal(cuenta.ok, true, cuenta.error);
    assert.equal(cuenta.source, 'fapro');

    process.env.FAPRO_SIMULADO_CLAVE_SII = 'clave-de-prueba';
    const mala = await real(() => fapro.vincularConClave(n.rut, 'otra-clave'));
    assert.equal(mala.ok, false);
    assert.match(mala.error ?? '', /HTTP 400.*no es correcta/);

    const otro = await real(() => fapro.vincularConClave('76543210-K', 'clave-de-prueba'));
    assert.equal(otro.ok, false);
    assert.match(otro.error ?? '', /no se encuentra autorizado/);

    const buena = await real(() => fapro.vincularConClave(n.rut, 'clave-de-prueba', 'lo que escribió'));
    assert.equal(buena.ok, true, buena.error);
    assert.deepEqual(buena.data, { id: 9101, business_name: n.razonSocial, rut: n.rut });
  });

  test('queda sincronizando hasta que pasa la demora; recién ahí aparece en la cartera', async () => {
    process.env.FAPRO_SIMULADO_DEMORA_MS = '60000';
    assert.equal((await real(() => fapro.estado(n.rut))).data?.conectada, false);
    await real(() => fapro.vincularConClave(n.rut, 'abcd'));
    assert.equal((await real(() => fapro.estado(n.rut))).data?.conectada, false);
    assert.deepEqual((await real(() => fapro.listarEmpresas())).data, []);
    process.env.FAPRO_SIMULADO_DEMORA_MS = '0';
    assert.equal((await real(() => fapro.estado(n.rut))).data?.conectada, true);
    const cartera = await real(() => fapro.listarEmpresas());
    assert.equal(cartera.data?.[0]?.business_name, n.razonSocial);
  });

  test('sin token o con un RUT que no es de prueba no entrega nada', async () => {
    const r = await fetch(`${process.env.FAPRO_BASE_URL}/api/v1.0/company/socios?rut=${n.rut}`);
    assert.equal(r.status, 401);
    const ajena = await real(() => fapro.socios('76543210-K'));
    assert.equal(ajena.ok, false);
    assert.match(ajena.error ?? '', /HTTP 404/);
  });

  test('las ventas del SII cuadran con HiGestio, salvo el ruido puesto a propósito', async () => {
    for (const neg of NEGOCIOS_DE_PRUEBA) {
      const v = await real(() => fapro.ventasPorMes(neg.rut));
      assert.equal(v.ok, true, v.error);
      assert.equal(v.data!.filter((f) => f.operacion === 'VENTA').length, 24);
      const sii = fapro.ventasSii(v.data!, HASTA, 12);
      for (const s of sii) {
        const m = neg.meses.find((x) => x.mes === s.mes)!;
        const erp = m.boleta.total + m.factura.total - m.devuelto.total;
        const ruido = neg.subdominio === 'panaderiaelmolino' && (s.mes === '2026-08' || s.mes === '2026-09');
        if (ruido) assert.ok(s.bruto > erp * 1.15, `${neg.subdominio} ${s.mes}: el SII tiene que ser mayor`);
        else assert.ok(Math.abs(s.bruto - erp) <= 1, `${neg.subdominio} ${s.mes}: ${s.bruto} contra ${erp}`);
      }
    }
  });

  test('socios, representante, carpeta, boletas, deuda y categoría tienen la forma que esperan las pantallas', async () => {
    const neg = NEGOCIOS_DE_PRUEBA[1];
    const socios = await real(() => fapro.socios(neg.rut));
    assert.equal(socios.data?.length, 3);
    const { accionistas, identidades } = fapro.aAccionistas(socios.data!);
    assert.deepEqual(accionistas.map((a) => [a.porcentaje, a.tipo]), [[50, 'persona'], [35, 'persona'], [15, 'empresa']]);
    assert.equal(identidades.acc_1.rut, neg.representante.rut);

    const reps = await real(() => fapro.representantes(neg.rut));
    assert.equal(`${reps.data?.[0].rut_representante}-${reps.data?.[0].dv_representante}`, neg.representante.rut);

    const carpeta = await real(() => fapro.carpetaTributaria(neg.rut));
    const resumen = fapro.resumenCarpeta(carpeta.data!, '2026-12-06');
    assert.equal(resumen.f29MesesDeclarados, 12);
    assert.deepEqual(resumen.f29PeriodosFaltantes, []);
    assert.equal(resumen.tieneObservaciones, false);
    assert.equal(resumen.inicioActividades, neg.inicio);
    assert.equal(resumen.socios.length, 3);

    const boletas = await real(() => fapro.boletasMes(neg.rut, '202611'));
    assert.equal(boletas.data?.[0].tipo_documento, 39);
    assert.equal(boletas.data?.[0].monto_total, neg.meses.at(-1)!.sii.boletas);
    assert.deepEqual((await real(() => fapro.boletasMes(neg.rut, '202001'))).data, []);

    assert.deepEqual((await real(() => fapro.deudaTgr(neg.rut))).data, []);
    assert.equal((await real(() => fapro.categoria(neg.rut))).data?.categoria, 'Pequeña Empresa');
  });
});
