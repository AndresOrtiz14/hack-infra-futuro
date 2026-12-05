/**
 * LA CARGA INICIAL DESDE EXCEL (O7 del PRD del onboarding), por HTTP y contra
 * Postgres real:
 *
 * - `?simular=true` responde exactamente lo mismo que la importación de verdad y
 *   no escribe nada: ni productos, ni clientes, ni stock, ni eventos del buzón.
 * - `stockInicial` abre la ficha del local activo con esa cantidad, solo para lo
 *   que la fila crea. Importar dos veces el mismo archivo no duplica el stock.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import {
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';

interface Resumen {
  creados: number;
  actualizados: number;
  errores: number;
  filas: Array<{ fila: number; resultado: string; nombre: string; motivo?: string; aviso?: string; stockInicial?: number }>;
}

interface Stock {
  productoId: string;
  cantidad: number;
}

/** El cuerpo de una respuesta, con la forma que se espera. */
const cuerpo = <T>(respuesta: request.Response): T => respuesta.body as T;

describe('La carga inicial desde Excel (O7) — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;

  jest.setTimeout(120_000);

  beforeAll(async () => {
    const entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const db = () => app.get(DataSource);

  /** Filas escritas por cualquiera en el negocio: productos, clientes, fichas de stock y eventos del buzón. */
  async function filasEscritas(): Promise<Record<string, number>> {
    const [fila]: Array<Record<string, number>> = await db().query(
      `SELECT (SELECT count(*)::int FROM catalogo_productos WHERE tenant_id = $1) AS productos,
              (SELECT count(*)::int FROM clientes_clientes WHERE tenant_id = $1) AS clientes,
              (SELECT count(*)::int FROM inventario_stocks WHERE tenant_id = $1) AS stocks,
              (SELECT count(*)::int FROM outbox_events WHERE tenant_id = $1) AS eventos`,
      [TENANT_ID_PRUEBA],
    );
    return fila;
  }

  const ARCHIVO = [
    { nombre: 'Coca Cola 1.5L', precio: '1.990', codigo: '7801610001', stockInicial: '24' },
    { nombre: 'Pan amasado', precio: '', stockInicial: '10' },
    { nombre: 'Queso chanco', precio: '8.990', unidad: 'kg', stockInicial: '3,5' },
  ];

  async function stockPorNombre(): Promise<Record<string, number>> {
    const productos = cuerpo<Array<{ id: string; nombre: string }>>(await http.get('/productos'));
    const stocks = cuerpo<Stock[]>(await http.get('/inventario/stock'));
    return Object.fromEntries(
      productos.map((producto) => [producto.nombre, stocks.find((stock) => stock.productoId === producto.id)?.cantidad ?? -1]),
    );
  }

  describe('POST /productos/importar', () => {
    it('la vista previa marca la fila sin precio, deja los otros dos con su stock y no escribe nada (O7-CA1, O7-RN1)', async () => {
      const antes = await filasEscritas();

      const vistaPrevia = await http.post('/productos/importar?simular=true').send({ filas: ARCHIVO });

      expect(vistaPrevia.status).toBe(201);
      expect(cuerpo<Resumen>(vistaPrevia)).toEqual({
        creados: 2,
        actualizados: 0,
        errores: 1,
        costosQueCambian: 0,
        filas: [
          { fila: 1, resultado: 'creado', nombre: 'Coca Cola 1.5L', stockInicial: 24 },
          { fila: 2, resultado: 'error', nombre: 'Pan amasado', motivo: 'Falta el precio.' },
          { fila: 3, resultado: 'creado', nombre: 'Queso chanco', stockInicial: 3.5 },
        ],
      });
      expect(await filasEscritas()).toEqual(antes);
    });

    it('la importación de verdad responde lo mismo que la vista previa y carga el stock en el local activo', async () => {
      const vistaPrevia = cuerpo<Resumen>(await http.post('/productos/importar?simular=true').send({ filas: ARCHIVO }));

      const deVerdad = await http.post('/productos/importar').send({ filas: ARCHIVO });

      expect(cuerpo<Resumen>(deVerdad)).toEqual(vistaPrevia);
      expect(await stockPorNombre()).toEqual({ 'Coca Cola 1.5L': 24, 'Queso chanco': 3.5 });
    });

    it('importar el mismo archivo otra vez: 0 creados y el stock igual (O7-CA2, O7-RN2)', async () => {
      await http.post('/productos/importar').send({ filas: ARCHIVO });

      const segunda = cuerpo<Resumen>(await http.post('/productos/importar').send({ filas: ARCHIVO }));

      expect(segunda).toMatchObject({ creados: 0, actualizados: 2, errores: 1 });
      expect(segunda.filas[0].aviso).toContain('su stock no se cambió');
      expect(await stockPorNombre()).toEqual({ 'Coca Cola 1.5L': 24, 'Queso chanco': 3.5 });
    });

    it('con dos locales, el stock va al local donde se importó y el otro nace en 0', async () => {
      const NORTE = '00000000-0000-4000-8000-0000000000b2';
      await db().query(
        `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, codigo_sii, direccion, es_casa_matriz, activa)
         VALUES ($1, $2, 'Local Norte', NULL, NULL, false, true)`,
        [NORTE, TENANT_ID_PRUEBA],
      );

      await http.post('/productos/importar').send({ filas: [ARCHIVO[0]] });

      const fichas: Array<{ sucursal_id: string; saldo_actual: string }> = await db().query(
        `SELECT sucursal_id, saldo_actual FROM inventario_stocks WHERE tenant_id = $1 ORDER BY sucursal_id`,
        [TENANT_ID_PRUEBA],
      );
      expect(fichas.map((ficha) => [ficha.sucursal_id, Number(ficha.saldo_actual)])).toEqual([
        [SUCURSAL_ID_PRUEBA, 24],
        [NORTE, 0],
      ]);
    });

    it('una planilla con las columnas opcionales vacías se carga igual, y la tasa de IVA vacía vale 19', async () => {
      // Así llega la fila de un Excel sin la columna IVA, o con celdas en blanco.
      const filas = [
        {
          nombre: 'Coca Cola 1.5L',
          precio: '1.990',
          tasaIva: '',
          codigo: '',
          unidad: ' ',
          costo: '',
          stockMinimo: '  ',
          marca: '',
          categoria: '',
          esAlcohol: '',
          codigosAlternativos: '',
          precioMayorista: ' ',
          mayoristaDesde: '',
          stockInicial: '',
        },
      ];

      const vistaPrevia = await http.post('/productos/importar?simular=true').send({ filas });
      const deVerdad = await http.post('/productos/importar').send({ filas });

      expect(vistaPrevia.body).toEqual({
        creados: 1,
        actualizados: 0,
        errores: 0,
        costosQueCambian: 0,
        filas: [{ fila: 1, resultado: 'creado', nombre: 'Coca Cola 1.5L' }],
      });
      expect(deVerdad.body).toEqual(vistaPrevia.body);
      const catalogo = cuerpo<Array<{ nombre: string; tasaIva: string }>>(await http.get('/productos'));
      expect(catalogo.map((producto) => [producto.nombre, producto.tasaIva])).toEqual([['Coca Cola 1.5L', '19']]);
    });

    // #100 de la lista del 29-11: la lista bajada antes de una compra traía el
    // costo de antes, y subirla lo devolvía a ese número.
    it('con costos=conservar, la planilla no le cambia el costo a lo que ya tenía uno', async () => {
      await http.post('/productos/importar').send({ filas: [{ nombre: 'Leche entera 1 L', precio: '1.190', costo: '800' }] });
      const [leche] = cuerpo<Array<{ id: string }>>(await http.get('/productos'));
      // La factura del martes: el costo sube a $850.
      await http.patch(`/productos/${leche.id}/costo`).send({ costo: 850 });

      const respuesta = await http
        .post('/productos/importar?costos=conservar')
        .send({ filas: [{ nombre: 'Leche entera 1 L', precio: '1.290', costo: '800' }] });

      expect(respuesta.status).toBe(201);
      expect(cuerpo<{ costosQueCambian: number }>(respuesta).costosQueCambian).toBe(0);
      const [despues] = cuerpo<Array<{ precio: number; costo: number }>>(await http.get('/productos'));
      expect(despues).toMatchObject({ precio: 1290, costo: 850 });
    });

    it('desde la vista consolidada no hay dónde dejar el stock: se rechaza sin escribir nada, simulando o no', async () => {
      const antes = await filasEscritas();
      const sinLocal = (url: string) =>
        request(app.getHttpServer() as App)
          .post(url)
          .set('X-Tenant', TENANT_ID_PRUEBA)
          .set('Authorization', `Bearer ${firmarTokenDePruebas(TENANT_ID_PRUEBA)}`)
          .send({ filas: ARCHIVO });

      const vistaPrevia = await sinLocal('/productos/importar?simular=true');
      const deVerdad = await sinLocal('/productos/importar');

      expect(vistaPrevia.status).toBe(409);
      expect(vistaPrevia.body).toMatchObject({ code: 'SIN_SUCURSAL_ACTIVA' });
      expect(deVerdad.body).toEqual(vistaPrevia.body);
      expect(await filasEscritas()).toEqual(antes);
    });
  });

  describe('POST /clientes/importar', () => {
    const CARTERA = [
      { nombre: 'Almacén Lila', rut: '76.123.456-0', email: 'lila@almacen.cl' },
      { nombre: 'RUT mal escrito', rut: '11.111.111-2' },
      { nombre: 'Doña Rosa', telefono: '+56 9 1234 5678' },
    ];

    it('la vista previa responde lo mismo que la importación de verdad y no escribe nada (O7-RF3, O7-RN1)', async () => {
      const antes = await filasEscritas();

      const vistaPrevia = await http.post('/clientes/importar?simular=true').send({ filas: CARTERA });

      expect(vistaPrevia.status).toBe(201);
      expect(cuerpo<Resumen>(vistaPrevia)).toMatchObject({ creados: 2, actualizados: 0, errores: 1 });
      expect(await filasEscritas()).toEqual(antes);

      const deVerdad = await http.post('/clientes/importar').send({ filas: CARTERA });

      expect(deVerdad.body).toEqual(vistaPrevia.body);
      expect((await filasEscritas()).clientes).toBe(antes.clientes + 2);
    });

    it('con las columnas opcionales vacías o con espacios el cliente se carga igual', async () => {
      const filas = [
        { nombre: 'Doña Rosa', rut: '', email: ' ', telefono: '', direccion: '  ', razonSocial: '', giro: ' ', comuna: '', ciudad: '' },
      ];

      const vistaPrevia = await http.post('/clientes/importar?simular=true').send({ filas });
      const deVerdad = await http.post('/clientes/importar').send({ filas });

      expect(vistaPrevia.body).toEqual({
        creados: 1,
        actualizados: 0,
        errores: 0,
        filas: [{ fila: 1, resultado: 'creado', nombre: 'Doña Rosa' }],
      });
      expect(deVerdad.body).toEqual(vistaPrevia.body);
    });
  });
  /**
   * QUIÉN PUEDE IMPORTAR (la regla de #138: cada ruta pide la clave de la pantalla
   * que la llama). La carga desde planilla vive en Productos y en Clientes, así
   * que pide `inventario` y `clientes`. Las claves que desde #138 LEEN el
   * catálogo o la cartera (el mostrador, el salón, Pedidos, Rutas) no importan
   * nada, ni siquiera en vista previa.
   */
  describe('Quién puede importar', () => {
    const importarComo = (modulos: string[], url: string, filas: unknown[]) => async () => {
      const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos });
      return request(app.getHttpServer() as App)
        .post(url)
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`)
        .send({ filas });
    };
    const PRODUCTOS = [{ nombre: 'Coca Cola 1.5L', precio: '1.990' }];
    const CLIENTES = [{ nombre: 'Doña Rosa' }];

    it('la pantalla Productos importa productos; las que solo leen el catálogo, no', async () => {
      expect((await importarComo(['inventario'], '/productos/importar?simular=true', PRODUCTOS)()).status).toBe(201);
      for (const modulos of [['ventas'], ['pedidos'], ['produccion']]) {
        expect((await importarComo(modulos, '/productos/importar?simular=true', PRODUCTOS)()).status).toBe(403);
      }
    });

    it('la pantalla Clientes importa clientes; las que solo leen la cartera, no', async () => {
      expect((await importarComo(['clientes'], '/clientes/importar?simular=true', CLIENTES)()).status).toBe(201);
      for (const modulos of [['ventas'], ['pedidos']]) {
        expect((await importarComo(modulos, '/clientes/importar?simular=true', CLIENTES)()).status).toBe(403);
      }
    });
  });
});
