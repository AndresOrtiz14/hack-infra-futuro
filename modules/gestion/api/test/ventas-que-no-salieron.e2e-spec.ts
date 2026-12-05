/**
 * LA VENTA QUE NO SALIÓ QUEDA EN LA BITÁCORA (03-12-2026), la haya cortado una
 * regla de la venta o un guard. La que salió bien no deja nada acá.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas, tokenDeUsuarioCon } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';

const NO_EXISTE = '3a7c1e90-0000-4000-8000-0000000000aa';

describe('Las ventas que no salieron — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
  });
  beforeEach(() => limpiarTablas(app));
  afterAll(() => cerrarApp(app));

  function anotadas(): Promise<Array<Record<string, unknown>>> {
    return app
      .get(DataSource)
      .query(
        `SELECT * FROM identidad_auditoria
          WHERE tenant_id = $1 AND que IN ('venta.no-salio', 'venta.cobro-no-entro') ORDER BY occurred_on`,
        [entorno.tenantId],
      );
  }

  function venta(extra: Record<string, unknown> = {}) {
    return {
      tipoDocumento: 'ticket',
      clienteId: NO_EXISTE,
      fecha: new Date().toISOString(),
      formaPago: 'contado',
      conCajaCerrada: true,
      lineas: [{ descripcion: 'Pan amasado', cantidad: 2, precioUnitario: 1000, tasaIva: '19' }],
      ...extra,
    };
  }

  it('la que se rechaza queda con quién, en qué local, qué vendía y por qué; el reintento no la repite', async () => {
    const mala = venta({ claveIdempotencia: 'intento-1', formaPago: 'trueque' });

    const respuesta = await entorno.http.post('/ventas').send(mala);
    await entorno.http.post('/ventas').send(mala);

    expect(respuesta.status).toBe(400);
    const filas = await anotadas();
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      que: 'venta.no-salio',
      usuario_id: USUARIO_ID_PRUEBA,
      sucursal_id: SUCURSAL_ID_PRUEBA,
      datos: { codigo: 'DATOS_INVALIDOS', estado: 400, productos: [{ descripcion: 'Pan amasado', cantidad: 2 }] },
    });
    expect(filas[0]?.detalle).toMatch(/^Una venta de 1 producto no salió: La forma de pago/);
  });

  it('la que falla al emitir queda con el id de la venta', async () => {
    const respuesta = await entorno.http.post(`/ventas/${NO_EXISTE}/emitir`).send();

    expect(respuesta.status).toBe(404);
    expect(await anotadas()).toMatchObject([{ que: 'venta.no-salio', objeto_id: NO_EXISTE, datos: { estado: 404 } }]);
  });

  it('el cobro que no entra queda con su monto', async () => {
    const respuesta = await entorno.http.post('/cobros').send({
      clienteId: NO_EXISTE,
      fecha: new Date().toISOString(),
      medioPago: 'trueque',
      imputaciones: [{ ventaId: NO_EXISTE, monto: 4300, saldoPendiente: 4300 }],
    });

    expect(respuesta.status).toBeGreaterThanOrEqual(400);
    const filas = await anotadas();
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ que: 'venta.cobro-no-entro', datos: { monto: 4300 } });
    expect(filas[0]?.detalle).toContain('$4.300');
  });

  it('también la que corta un guard, antes de llegar a la venta', async () => {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos: ['clientes'] });
    const respuesta = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/ventas')
      .set('X-Tenant', entorno.tenantId)
      .set('Authorization', `Bearer ${token}`)
      .send(venta());

    expect(respuesta.status).toBe(403);
    expect(await anotadas()).toMatchObject([{ datos: { codigo: 'MODULO_NO_OTORGADO' } }]);
  });

  it('la que sale bien y la que llega sin sesión no dejan nada', async () => {
    const buena = await entorno.http.post('/ventas').send(venta());
    const sinSesion = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/ventas')
      .set('X-Tenant', entorno.tenantId)
      .send(venta());

    expect([buena.status, sinSesion.status]).toEqual([201, 401]);
    expect(await anotadas()).toEqual([]);
  });
});
