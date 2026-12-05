/**
 * LO DE ADMINISTRAR, SOLO PARA ADMINISTRADORES (auditoría 19-10-2026).
 *
 * Con el permiso de Configuración bastaba para abrir y cerrar locales y para
 * cambiar el RUT del negocio; con el de Ventas, el perfil "Vender y cobrar" se
 * bajaba un año de ventas en Excel; y con el de SII, cualquiera reemitía un
 * documento con folio nuevo o daba un sobre por llegado. Se prueba con el
 * token usado a mano contra la API, que es el único permiso de verdad.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import {
  AppDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';

describe('lo de administrar, solo para administradores', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const como = async (modulos: string[]) => {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos });
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    const conSesion = (r: request.Test) =>
      r.set('X-Tenant', entorno.tenantId).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    return {
      get: (url: string) => conSesion(request(servidor).get(url)),
      post: (url: string) => conSesion(request(servidor).post(url)),
      patch: (url: string) => conSesion(request(servidor).patch(url)),
    };
  };

  it('el perfil "Vender y cobrar" no se baja el Excel de las ventas; quien ve el Resumen sí', async () => {
    const cajero = await como(['ventas', 'tesoreria', 'clientes']);
    expect((await cajero.get('/informes/ventas.xlsx?desde=2026-01-01&hasta=2026-10-19')).status).toBe(403);
    const encargado = await como(['ventas', 'dashboard']);
    expect((await encargado.get('/informes/ventas.xlsx?desde=2026-10-01&hasta=2026-10-19')).status).toBe(200);
  });

  it('con el permiso de Configuración no se abren ni se cierran locales', async () => {
    const conConfig = await como(['config']);
    expect((await conConfig.post('/sucursales').send({ nombre: 'Local Norte' })).status).toBe(403);
    expect((await conConfig.patch(`/sucursales/${SUCURSAL_ID_PRUEBA}/cerrar`)).status).toBe(403);
    expect((await conConfig.patch(`/sucursales/${SUCURSAL_ID_PRUEBA}/abrir`)).status).toBe(403);
  });

  it('con el permiso de Configuración no se cambian el RUT ni el correo del negocio', async () => {
    const conConfig = await como(['config']);
    expect((await conConfig.patch('/configuracion/negocio').send({ rut: '76.123.456-0' })).status).toBe(403);
  });

  it('con el permiso del SII no se reemite un documento ni se resuelve un sobre', async () => {
    const conFiscal = await como(['fiscal']);
    const id = '00000000-0000-4000-8000-0000000000ff';
    expect((await conFiscal.post(`/fiscal/procesos/dte/${id}/reemitir`)).status).toBe(403);
    expect((await conFiscal.post(`/fiscal/procesos/sobres/${id}/resolver-envio`).send({ llego: false })).status).toBe(403);
  });

  // Hallazgo F1.8 del ciclo fiscal del 01-12: con una fecha futura marcaba
  // como avisados los vencimientos de verdad y mandaba correos falsos.
  it('con el permiso del SII no se evalúan los vencimientos a mano', async () => {
    const conFiscal = await como(['fiscal']);
    expect((await conFiscal.post('/fiscal/procesos/evaluar-vencimientos').send({ hoy: '2030-01-01' })).status).toBe(403);
  });

  // Auditoría 19-10: cerrar un local con mercadería adentro la dejaba fuera de
  // todo sin preguntar. No es de permisos, pero es la misma ruta de locales.
  it('cerrar un local con mercadería pregunta antes, y con la confirmación lo cierra', async () => {
    const admin = entorno.http;
    const norte = randomUUID();
    await app.get(DataSource).query(
      `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, codigo_sii, direccion, es_casa_matriz, activa)
       VALUES ($1, $2, 'Local Norte', NULL, NULL, false, true)`,
      [norte, entorno.tenantId],
    );
    await app.get(DataSource).query(
      `INSERT INTO inventario_stocks (id, tenant_id, producto_id, sucursal_id, saldo_actual, stock_minimo) VALUES ($1, $2, $3, $4, 5, 0)`,
      [randomUUID(), entorno.tenantId, randomUUID(), norte],
    );

    const sinConfirmar = await admin.patch(`/sucursales/${norte}/cerrar`);
    expect(sinConfirmar.status).toBe(409);
    expect((sinConfirmar.body as { code?: string }).code).toBe('SUCURSAL_CON_STOCK');

    expect((await admin.patch(`/sucursales/${norte}/cerrar`).send({ aunConStock: true })).status).toBe(200);
  });
});
