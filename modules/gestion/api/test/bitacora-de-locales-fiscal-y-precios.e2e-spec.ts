/**
 * RE-AUDITORÍA DEL 19-10, PUNTO 13: LO QUE NO QUEDABA EN LA BITÁCORA.
 *
 * - Corregir un local (y su código SII, que va en cada documento), cerrarlo y
 *   reabrirlo.
 * - Los trámites con el SII desde Configuración: el certificado y los folios.
 * - El precio y el costo de los productos (verificación: ya los anotaba el
 *   suscriptor de eventos).
 * - Y que el cajero no se baje el costo de cada producto por la API.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

describe('Bitácora de locales, trámites con el SII y precios; el costo que no ve el cajero', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let dataSource: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(dataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const bitacora = async (que: string) =>
    dataSource.query<Array<{ detalle: string; objeto_id: string | null }>>(
      `SELECT detalle, objeto_id FROM identidad_auditoria WHERE tenant_id = $1 AND que = $2 ORDER BY occurred_on`,
      [TENANT_ID_PRUEBA, que],
    );

  describe('los locales', () => {
    async function abrirNorte(): Promise<string> {
      await dataSource.query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-bitacora-locales', 'botilleria', 'inicio', 'activo', 9)
         ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
        [TENANT_ID_PRUEBA],
      );
      const r = await http.post('/sucursales').send({ nombre: 'Sucursal Norte' });
      expect(r.status).toBe(201);
      return (r.body as { id: string }).id;
    }

    it('corregir el código SII de un local queda en la bitácora con lo que cambió', async () => {
      const norte = await abrirNorte();
      const r = await http.patch(`/sucursales/${norte}`).send({ codigoSii: '81234567' });
      expect(r.status).toBe(200);

      const filas = await bitacora('local.corregido');
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ objeto_id: norte });
      expect(filas[0].detalle).toContain('código SII 81234567');
    });

    it('cerrar y reabrir un local quedan en la bitácora', async () => {
      const norte = await abrirNorte();
      expect((await http.patch(`/sucursales/${norte}/cerrar`).send({ aunConStock: true })).status).toBe(200);
      expect((await http.patch(`/sucursales/${norte}/abrir`).send({})).status).toBe(200);

      expect((await bitacora('local.cerrado')).map((f) => f.detalle)).toEqual([
        'Cerró un local aunque le quedaba mercadería',
      ]);
      expect((await bitacora('local.reabierto')).map((f) => f.objeto_id)).toEqual([norte]);
    });
  });

  it('registrar el certificado digital a mano queda en la bitácora, con su RUT y vigencia', async () => {
    const r = await http
      .post('/fiscal/certificados')
      .send({ rutContribuyente: '76.123.456-0', serie: '0A1B2C3D', notValidAfter: '2027-10-01T00:00:00.000Z' });
    expect(r.status).toBe(201);

    const filas = await bitacora('sii.certificado');
    expect(filas).toHaveLength(1);
    expect(filas[0].detalle).toContain('76.123.456-0');
  });

  describe('el precio y el costo de los productos', () => {
    it('cambiar el precio, el costo o repreciar varios queda en la bitácora', async () => {
      const coca = ((await http.post('/productos').send({ nombre: 'Coca 1,5', precio: 1990, tasaIva: '19' })).body as {
        id: string;
      }).id;

      expect((await http.patch(`/productos/${coca}/precio`).send({ precio: 2190 })).status).toBe(200);
      expect((await http.patch(`/productos/${coca}/costo`).send({ costo: 1100 })).status).toBe(200);
      expect((await http.patch('/productos/precios').send({ precios: [{ productoId: coca, precio: 2290 }] })).status).toBe(
        200,
      );

      expect((await bitacora('producto.precio')).map((f) => f.detalle)).toEqual([
        'Cambió el precio de $1.990 a $2.190',
        'Cambió el precio de $2.190 a $2.290',
      ]);
      expect((await bitacora('producto.costo')).map((f) => f.detalle)).toEqual(['Puso el costo en $1.100']);
    });
  });

  /**
   * Auditoría del 12-11-2026: el cajero con Ventas le pactaba $1 a un conocido
   * y el tope de descuento dejaba de mirar, sin que quedara quién lo pactó.
   */
  describe('el precio especial por cliente', () => {
    const clienteId = 'b2c3d4e5-0000-0000-0000-000000000000';
    const como = (token: string) => {
      const servidor = app.getHttpServer() as Parameters<typeof request>[0];
      const con = (r: request.Test) =>
        r.set('X-Tenant', TENANT_ID_PRUEBA).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
      return {
        put: (body: Record<string, unknown>) => con(request(servidor).put('/precios-cliente')).send(body),
        quitar: (query: Record<string, string>) => con(request(servidor).delete('/precios-cliente')).query(query),
        resolver: (query: Record<string, string>) => con(request(servidor).get('/precios-cliente/resolver')).query(query),
      };
    };

    it('lo pone y lo quita solo un administrador; el que vende lo sigue viendo para cobrar', async () => {
      const coca = ((await http.post('/productos').send({ nombre: 'Coca 1,5', precio: 1990, tasaIva: '19' })).body as {
        id: string;
      }).id;
      expect((await http.put('/precios-cliente').send({ productoId: coca, clienteId, precio: 1800 })).status).toBe(200);
      const cajero = como(await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['ventas', 'clientes'] }));

      expect((await cajero.put({ productoId: coca, clienteId, precio: 1 })).status).toBe(403);
      expect((await cajero.quitar({ productoId: coca, clienteId })).status).toBe(403);
      const resuelto = await cajero.resolver({ productoId: coca, clienteId });
      expect(resuelto.status).toBe(200);
      expect(resuelto.body).toMatchObject({ precio: 1800, especial: true });
    });

    it('ponerlo, cambiarlo y quitarlo queda en la bitácora con los precios', async () => {
      const coca = ((await http.post('/productos').send({ nombre: 'Coca 1,5', precio: 1990, tasaIva: '19' })).body as {
        id: string;
      }).id;

      await http.put('/precios-cliente').send({ productoId: coca, clienteId, precio: 1800 });
      await http.put('/precios-cliente').send({ productoId: coca, clienteId, precio: 1700 });
      await http.delete('/precios-cliente').query({ productoId: coca, clienteId });
      await http.delete('/precios-cliente').query({ productoId: coca, clienteId });

      expect(await bitacora('precio-cliente.fijado')).toEqual([
        { detalle: 'Le puso a un cliente un precio especial de $1.800', objeto_id: coca },
        { detalle: 'Le cambió a un cliente el precio especial de $1.800 a $1.700', objeto_id: coca },
      ]);
      // El segundo quitar no encontró nada que quitar: no se anota.
      expect(await bitacora('precio-cliente.quitado')).toEqual([
        { detalle: 'Le quitó a un cliente el precio especial de $1.700', objeto_id: coca },
      ]);
    });
  });

  describe('el cajero no lee el costo por la API', () => {
    function con(token: string) {
      return request(app.getHttpServer() as Parameters<typeof request>[0])
        .get('/productos')
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`);
    }

    it('al que solo vende le llega el producto sin costo; al de Stock, con su costo', async () => {
      await http.post('/productos').send({ nombre: 'Pisco 35', precio: 6990, tasaIva: '19', costo: 4200 });
      const cajero = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['ventas'] });
      const bodega = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['ventas', 'inventario'] });

      const delCajero = (await con(cajero)).body as Array<{ nombre: string; precio: number; costo: number | null }>;
      const deBodega = (await con(bodega)).body as Array<{ nombre: string; costo: number | null }>;

      expect(delCajero.find((p) => p.nombre === 'Pisco 35')).toMatchObject({ precio: 6990, costo: null });
      expect(deBodega.find((p) => p.nombre === 'Pisco 35')?.costo).toBe(4200);
    });
  });
});
