/**
 * APAGAR UN MÓDULO CORTA TAMBIÉN SU API (#156 y #32 de la lista del 29-11-2026).
 *
 * Traspasos y Guías abrían también con el permiso de Stock, así que apagarlos
 * solo cambiaba la pantalla: quien tenía Stock seguía traspasando y leyendo
 * guías por la API. Y con Envases apagado el servidor seguía aceptando el
 * renglón del casco, que va sin IVA. Se recorre por HTTP, contra Postgres
 * real, con los módulos del negocio puestos en la base.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';
import {
  AppDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

const BASE = ['dashboard', 'ventas', 'clientes', 'inventario', 'tesoreria', 'config'];

describe('Apagar un módulo corta su API — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let ds: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    ds = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(ds);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** El negocio de las pruebas, con lo que tiene encendido. */
  async function negocio(encendidos: string[]): Promise<void> {
    await ds.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado)
       VALUES ($1, 'Botillería de Pruebas', 'modulos-pruebas', 'botilleria', 'inicio', 'activo')
       ON CONFLICT (id) DO NOTHING`,
      [TENANT_ID_PRUEBA],
    );
    await ds.query(`UPDATE tenancy_configuraciones SET jsonb_modulos_activos = $2::jsonb WHERE tenant_id = $1`, [
      TENANT_ID_PRUEBA,
      JSON.stringify(encendidos),
    ]);
    app.get(VigenciaDelPlanCache).olvidarTodo();
  }

  /** Una persona REAL con esos módulos y nada más. */
  async function como(permisos: { esAdmin?: boolean; modulos?: string[] }) {
    const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, permisos);
    const con = (pedido: request.Test) =>
      pedido.set('X-Tenant', TENANT_ID_PRUEBA).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];
    return {
      get: (url: string) => con(request(servidor()).get(url)),
      post: (url: string, body: Record<string, unknown>) => con(request(servidor()).post(url)).send(body),
    };
  }

  const codigo = (r: request.Response) => (r.body as { code?: string }).code;

  it('Traspasos apagado: el de Stock ya no arma traspasos, pero sigue viendo la lista; encendido, arma', async () => {
    await negocio(BASE);
    const deStock = await como({ modulos: ['inventario'] });

    expect((await deStock.get('/traspasos')).status).toBe(200);
    const crear = await deStock.post('/traspasos', { destinoId: SUCURSAL_ID_PRUEBA, lineas: [] });
    expect(crear.status).toBe(403);
    expect(codigo(crear)).toBe('MODULO_APAGADO');

    await negocio([...BASE, 'traspasos']);
    expect(codigo(await deStock.post('/traspasos', { destinoId: SUCURSAL_ID_PRUEBA, lineas: [] }))).not.toBe('MODULO_APAGADO');
  });

  it('apagar Traspasos con mercadería en camino: el Norte la recibe igual, y no se arma uno nuevo (hallazgo 2.1 del 01-12)', async () => {
    await negocio([...BASE, 'traspasos']);
    await ds.query(`UPDATE tenancy_tenants SET sucursales_adicionales = 9 WHERE id = $1`, [TENANT_ID_PRUEBA]);
    app.get(VigenciaDelPlanCache).olvidarTodo();
    const admin = await como({ esAdmin: true });
    const abierto = await admin.post('/sucursales', { nombre: 'Norte' });
    expect(abierto.status).toBe(201);
    const norte = (abierto.body as { id: string }).id;

    const creado = await admin.post('/productos', { nombre: 'Coca 1,5 L', precio: 1990, tasaIva: '19', costo: 1000 });
    expect(creado.status).toBe(201);
    const coca = (creado.body as { id: string }).id;
    expect((await admin.post(`/inventario/stock/${coca}/entrada`, { cantidad: 30, motivo: 'compra' })).status).toBe(201);

    // El Centro manda 20 cajas al Norte: salen del Centro y quedan en camino.
    const armado = await admin.post('/traspasos', { destinoId: norte, lineas: [{ productoId: coca, cantidad: 20 }] });
    expect(armado.status).toBe(201);
    const id = (armado.body as { traspaso: { id: string } }).traspaso.id;
    expect((await admin.post(`/traspasos/${id}/enviar`, {})).status).toBe(201);
    const otro = await admin.post('/traspasos', { destinoId: norte, lineas: [{ productoId: coca, cantidad: 5 }] });
    expect(otro.status).toBe(201);
    const borrador = (otro.body as { traspaso: { id: string } }).traspaso.id;

    // El dueño apaga Traspasos.
    await negocio(BASE);

    // Lo que va en camino se ve, se recibe y se anula.
    expect((await admin.get('/traspasos?ver=todos')).status).toBe(200);
    expect((await admin.get('/traspasos/en-camino')).status).toBe(200);
    expect((await admin.get(`/traspasos/${id}`)).status).toBe(200);
    expect((await admin.post(`/traspasos/${borrador}/anular`, {})).status).toBe(201);
    const enNorte = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: true });
    const recibido = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post(`/traspasos/${id}/recibir`)
      .set('X-Tenant', TENANT_ID_PRUEBA)
      .set('X-Sucursal', norte)
      .set('Authorization', `Bearer ${enNorte}`)
      .send({});
    expect(recibido.status).toBe(201);
    expect((recibido.body as { traspaso: { estado: string } }).traspaso.estado).toBe('recibido');

    // Pero no se empieza uno nuevo: ni armarlo, ni mandarlo.
    const nuevo = await admin.post('/traspasos', { destinoId: norte, lineas: [{ productoId: coca, cantidad: 5 }] });
    expect(nuevo.status).toBe(403);
    expect(codigo(nuevo)).toBe('MODULO_APAGADO');
  });

  it('Guías y Traspasos apagados: las guías no se leen, ni siquiera el administrador', async () => {
    await negocio(BASE);
    const admin = await como({ esAdmin: true });

    const estado = await admin.get('/fiscal/guias/estado');
    expect(estado.status).toBe(403);
    expect(codigo(estado)).toBe('MODULO_APAGADO');

    // Con Traspasos encendido se leen: la guía del traslado entre locales.
    await negocio([...BASE, 'traspasos']);
    expect((await admin.get('/fiscal/guias/estado')).status).toBe(200);
  });

  it('Envases apagado: la venta con casco se rechaza; sin casco sigue andando; encendido, el casco entra', async () => {
    await negocio(BASE);
    const cajera = await como({ modulos: ['ventas', 'clientes'] });
    const cliente = await cajera.post('/clientes', { nombre: 'Cliente de mostrador' });
    expect(cliente.status).toBe(201);
    const venta = (lineas: Array<Record<string, unknown>>) =>
      cajera.post('/ventas', {
        tipoDocumento: 'boleta',
        clienteId: (cliente.body as { id: string }).id,
        fecha: '2026-11-29T12:00:00.000Z',
        formaPago: 'contado',
        conCajaCerrada: true,
        lineas,
      });
    const cerveza = { descripcion: 'Cerveza 1 L', cantidad: 1, precioUnitarioBruto: 2000, tasaIva: '19' };
    const casco = { descripcion: 'Garantía casco', cantidad: 1, precioUnitarioBruto: 300, tasaIva: '0', garantiaEnvase: true };

    const conCasco = await venta([cerveza, casco]);
    expect(conCasco.status).toBe(403);
    expect(codigo(conCasco)).toBe('MODULO_APAGADO');
    const sinCasco = await venta([cerveza]);
    expect(sinCasco.status).toBe(201);
    // Tampoco se le agrega el casco después al borrador.
    const id = (sinCasco.body as { id: string }).id;
    expect(codigo(await cajera.post(`/ventas/${id}/lineas`, { linea: casco }))).toBe('MODULO_APAGADO');
    expect(codigo(await cajera.post(`/ventas/${id}/lineas/envase`, { productoId: id, cantidad: 1 }))).toBe('MODULO_APAGADO');

    await negocio([...BASE, 'envases_retornables']);
    expect((await venta([cerveza, casco])).status).toBe(201);
  });
});
