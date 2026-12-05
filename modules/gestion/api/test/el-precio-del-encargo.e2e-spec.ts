/**
 * EL PRECIO DEL ENCARGO PASA POR EL TOPE DEL DESCUENTO (hallazgo H5 del
 * 03-12-2026).
 *
 * En Vender, un producto de lista $10.000 vendido a $1 responde 409
 * DESCUENTO_SIN_AUTORIZAR. Como encargo a $1 se tomaba sin preguntar, y el
 * retiro sacaba la boleta por $1. Ahora tomar y corregir el encargo comparan el
 * precio con la lista, como Vender: más allá del tope piden la autorización de
 * un administrador. El retiro no vuelve a pedir nada: el precio ya quedó
 * pactado. Se recorre por HTTP contra Postgres real, con la sesión de un cajero.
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
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

describe('El precio del encargo pasa por el tope del descuento — E2E HTTP', () => {
  let app: INestApplication;
  /** Un cajero, que no es administrador. */
  let cajero: ClienteDePruebas;
  /** La sesión del administrador (el usuario de pruebas de siempre). */
  let admin: ClienteDePruebas;
  let entorno: AppDePruebas;
  let torta: string;
  let cliente: string;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    admin = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
    await conClaveDeAdminE2E(app);
    const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['ventas', 'encargos', 'clientes'] });
    const agente = request(app.getHttpServer() as Parameters<typeof request>[0]);
    const con = (req: request.Test) =>
      req.set('X-Tenant', TENANT_ID_PRUEBA).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    cajero = {
      get: (url) => con(agente.get(url)),
      post: (url) => con(agente.post(url)),
      patch: (url) => con(agente.patch(url)),
      put: (url) => con(agente.put(url)),
      delete: (url) => con(agente.delete(url)),
    };
    expect((await admin.patch('/configuracion/tope-descuento').send({ porcentaje: 20 })).status).toBeLessThan(300);
    const producto = await admin.post('/productos').send({ nombre: 'Torta mil hojas', precio: 10000, tasaIva: '19' });
    expect(producto.status).toBe(201);
    torta = (producto.body as { id: string }).id;
    const nuevo = await cajero.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    expect(nuevo.status).toBe(201);
    cliente = (nuevo.body as { id: string }).id;
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const items = (precioUnitario: number, cantidad = 1) => [
    { productoId: torta, descripcion: 'Torta mil hojas', cantidad, precioUnitario },
  ];

  const tomar = (quien: ClienteDePruebas, precioUnitario: number, extra: Record<string, unknown> = {}) =>
    quien.post('/encargos').send({ clienteId: cliente, fechaRetiro: '2026-12-20', items: items(precioUnitario), ...extra });

  async function autorizar(porcentaje: number): Promise<string> {
    const r = await cajero
      .post('/mostrador/autorizar-descuento')
      .send({ clave: CLAVE_DE_ADMIN_E2E, porcentaje, monto: 9999, sobre: 'Torta mil hojas' });
    expect(r.status).toBe(200);
    return (r.body as { autorizacionId: string }).autorizacionId;
  }

  it('tomar a $1 sin clave da 409 DESCUENTO_SIN_AUTORIZAR, y no queda el encargo', async () => {
    const r = await tomar(cajero, 1);

    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe('DESCUENTO_SIN_AUTORIZAR');
    expect((await admin.get('/encargos')).body).toHaveLength(0);
  });

  it('a precio de lista, o bajo hasta el tope, se toma como siempre', async () => {
    expect((await tomar(cajero, 10000)).status).toBe(201);
    expect((await tomar(cajero, 8000)).status).toBe(201);
  });

  it('con la autorización pasa, y el retiro no vuelve a pedir nada: la boleta sale al precio autorizado', async () => {
    const autorizacion = await autorizar(100);
    const tomado = await tomar(cajero, 1, { autorizacionDescuentoId: autorizacion });
    expect(tomado.status).toBe(201);
    const { id } = tomado.body as { id: string };

    // Esa autorización ya es de este encargo: otro no la puede usar.
    expect((await tomar(cajero, 1, { autorizacionDescuentoId: autorizacion })).status).toBe(409);

    const retiro = await cajero.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta' });
    expect(retiro.status).toBe(200);
    const venta = await admin.get(`/ventas/${(retiro.body as { ventaId: string }).ventaId}`);
    expect((venta.body as { totales: { total: number } }).totales.total).toBe(1);
  });

  it('corregir a un precio más bajo pide la clave; con ella pasa, y corregirlo otra vez al mismo precio no', async () => {
    const { id } = (await tomar(cajero, 10000)).body as { id: string };

    const sinClave = await cajero.patch(`/encargos/${id}`).send({ items: items(1) });
    expect(sinClave.status).toBe(409);
    expect((sinClave.body as { code: string }).code).toBe('DESCUENTO_SIN_AUTORIZAR');

    const autorizacion = await autorizar(100);
    const conClave = await cajero.patch(`/encargos/${id}`).send({ items: items(1), autorizacionDescuentoId: autorizacion });
    expect(conClave.status).toBe(200);
    expect(conClave.body).toEqual({ total: 1, saldo: 1 });

    // Eran dos: el precio ya quedó autorizado para este encargo.
    const otraVez = await cajero.patch(`/encargos/${id}`).send({ items: items(1, 2) });
    expect(otraVez.status).toBe(200);
    expect(otraVez.body).toEqual({ total: 2, saldo: 2 });
  });

  it('el administrador toma y corrige bajo la lista sin clave', async () => {
    const tomado = await tomar(admin, 1);
    expect(tomado.status).toBe(201);

    const { id } = (await tomar(admin, 10000)).body as { id: string };
    const corregido = await admin.patch(`/encargos/${id}`).send({ items: items(500) });
    expect(corregido.status).toBe(200);
    expect(corregido.body).toEqual({ total: 500, saldo: 500 });
  });
});
