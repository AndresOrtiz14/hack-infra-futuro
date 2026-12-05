/**
 * LA VENTA SIN COSTO LA ABRE UN ADMINISTRADOR, O QUIEN TRAE SU CLAVE (#4 de la
 * lista del 29-11-2026).
 *
 * `sin_costo` saca la mercadería del stock y no espera plata. Ninguna pantalla
 * la usa, y por la API la abría cualquier cajero, sin clave ni rastro. Se
 * recorre por HTTP, contra Postgres real: el cajero solo, el cajero con la
 * autorización de un administrador, el administrador, y lo que queda en la
 * bitácora.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  CLAVE_DE_ADMIN_E2E,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  limpiarTablas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';

describe('Venta sin costo — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Un cajero de verdad: Vender, y nada más. */
  async function cajero() {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos: ['ventas'] });
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    return (url: string, body: Record<string, unknown>) =>
      request(servidor)
        .post(url)
        .set('X-Tenant', entorno.tenantId)
        .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`)
        .send(body);
  }

  const sinCosto = (clienteId: string, extra: Record<string, unknown> = {}) => ({
    tipoDocumento: 'ticket',
    clienteId,
    fecha: new Date().toISOString(),
    formaPago: 'sin_costo',
    lineas: [{ descripcion: 'Pisco 35°', cantidad: 2, precioUnitarioBruto: 6990, tasaIva: '0' }],
    ...extra,
  });

  async function cliente(): Promise<string> {
    return ((await http.post('/clientes').send({ nombre: 'Consumidor final' })).body as { id: string }).id;
  }

  it('el cajero solo no la abre; con la autorización de un administrador por la venta entera, sí', async () => {
    const clienteId = await cliente();
    const comoCajero = await cajero();

    const sola = await comoCajero('/ventas', sinCosto(clienteId));
    expect([sola.status, (sola.body as { code: string }).code]).toEqual([409, 'SIN_COSTO_SIN_AUTORIZAR']);

    const poco = await comoCajero('/mostrador/autorizar-descuento', { clave: CLAVE_DE_ADMIN_E2E, porcentaje: 30, monto: 0 });
    const conPoco = await comoCajero('/ventas', sinCosto(clienteId, { autorizacionDescuentoId: (poco.body as { autorizacionId: string }).autorizacionId }));
    expect([conPoco.status, (conPoco.body as { code: string }).code]).toEqual([409, 'SIN_COSTO_SIN_AUTORIZAR']);

    const entera = await comoCajero('/mostrador/autorizar-descuento', {
      clave: CLAVE_DE_ADMIN_E2E,
      porcentaje: 100,
      monto: 13980,
      sobre: 'Venta sin costo',
    });
    expect(entera.status).toBe(200);
    const autorizada = await comoCajero(
      '/ventas',
      sinCosto(clienteId, { autorizacionDescuentoId: (entera.body as { autorizacionId: string }).autorizacionId }),
    );
    expect(autorizada.status).toBe(201);
  });

  it('el administrador la abre sin más, y al emitirla queda en la bitácora con su número y su plata', async () => {
    const clienteId = await cliente();

    const borrador = await http.post('/ventas').send(sinCosto(clienteId));
    expect(borrador.status).toBe(201);
    const ventaId = (borrador.body as { id: string }).id;
    const emitida = await http.post(`/ventas/${ventaId}/emitir`);
    expect(emitida.status).toBe(201);

    const filas: Array<{ objeto_id: string; detalle: string }> = await app
      .get(DataSource)
      .query(`SELECT objeto_id, detalle FROM identidad_auditoria WHERE que = 'venta.sin-costo'`);
    expect(filas).toEqual([
      {
        objeto_id: ventaId,
        detalle: `Emitió sin costo la venta N° ${(emitida.body as { correlativo: number }).correlativo} por $13.980: la mercadería sale sin cobrarse`,
      },
    ]);
  });

  it('las ventas al contado no se anotan', async () => {
    const clienteId = await cliente();
    const borrador = await http.post('/ventas').send(sinCosto(clienteId, { formaPago: 'contado' }));
    expect((await http.post(`/ventas/${(borrador.body as { id: string }).id}/emitir`)).status).toBe(201);

    expect(await app.get(DataSource).query(`SELECT 1 FROM identidad_auditoria WHERE que = 'venta.sin-costo'`)).toEqual([]);
  });
});
