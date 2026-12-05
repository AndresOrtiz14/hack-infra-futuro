/**
 * LA LISTA DE STOCK DE A UNA PÁGINA, CONTRA POSTGRES (26-11-2026).
 *
 * `GET /inventario/stock/pagina` hace en la base lo que la pantalla Stock
 * hacía en el navegador: cruzar cada ficha con su producto, buscar, filtrar
 * por "para reponer" o "con faltante", ordenar (el faltante primero, después
 * lo que hay que reponer, el resto por nombre) y sumar las tarjetas de arriba.
 * Estos casos comprueban que dé lo mismo.
 *
 * `GET /inventario/stock` (todas las fichas) no cambia: la cubre
 * `inventario.e2e-spec.ts`.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

interface Pagina {
  filas: Array<{
    producto: { id: string; nombre: string; costo: number | null; activo: boolean };
    stock: { productoId: string; cantidad: number; stockMinimo: number; bajoMinimo: boolean };
  }>;
  pagina: number;
  porPagina: number;
  paginas: number;
  total: number;
  resumen: { fichas: number; plata: number; bajo: number; sinStock: number; negativos: number };
}

describe('Stock de a una página — E2E HTTP', () => {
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
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Crea el producto (nace con su ficha en 0 y su mínimo) y le deja `cantidad` en el local. */
  async function conStock(
    nombre: string,
    cantidad: number,
    extra: Record<string, unknown> = {},
  ): Promise<string> {
    // Con costo, el precio al doble: un margen de más de 300 % pide confirmarlo (409).
    const precio = typeof extra.costo === 'number' ? extra.costo * 2 : 1000;
    const creado = await http.post('/productos').send({ nombre, precio, tasaIva: '19', ...extra });
    expect(creado.status).toBe(201);
    const id = (creado.body as { id: string }).id;
    if (cantidad !== 0) {
      // Directo en la base: el faltante (negativo) solo lo deja una venta, y acá no hace falta una.
      await app
        .get(DataSource)
        .query('UPDATE inventario_stocks SET saldo_actual = $1 WHERE producto_id = $2', [cantidad, id]);
    }
    return id;
  }

  async function pagina(query: Record<string, string | number> = {}): Promise<Pagina> {
    const params = new URLSearchParams(Object.entries(query).map(([k, v]): [string, string] => [k, String(v)]));
    const respuesta = await http.get(`/inventario/stock/pagina?${params.toString()}`);
    expect(respuesta.status).toBe(200);
    return respuesta.body as Pagina;
  }

  const nombres = async (query: Record<string, string | number>) =>
    (await pagina(query)).filas.map((f) => f.producto.nombre);

  it('primero el faltante, después lo que hay que reponer, el resto por nombre; con el resumen de todas', async () => {
    await conStock('Zapallo', 10, { costo: 100 });
    await conStock('Arroz', 3, { stockMinimo: 5, costo: 200 });
    await conStock('Bebida', -2, { costo: 300 });
    await conStock('Azúcar', 0);
    await conStock('Ácido cítrico', 4, { costo: 50 });

    const primera = await pagina({ porPagina: 2 });
    const todo = await nombres({});

    expect(todo).toEqual(['Bebida', 'Arroz', 'Ácido cítrico', 'Azúcar', 'Zapallo']);
    expect(primera.filas.map((f) => f.producto.nombre)).toEqual(['Bebida', 'Arroz']);
    expect(primera).toMatchObject({ pagina: 1, porPagina: 2, paginas: 3, total: 5 });
    // 10×100 + 3×200 + 4×50; el negativo y el sin costo no suman.
    expect(primera.resumen).toEqual({ fichas: 5, plata: 1800, bajo: 1, sinStock: 1, negativos: 1 });
    expect(primera.filas[1].stock).toMatchObject({ cantidad: 3, stockMinimo: 5, bajoMinimo: true });
  });

  it('las vistas de reponer y de faltante, y una página después de la última es la última', async () => {
    await conStock('Arroz', 3, { stockMinimo: 5 });
    await conStock('Bebida', -2);
    await conStock('Café', 8, { stockMinimo: 8 });
    await conStock('Té', 20, { stockMinimo: 5 });

    expect(await nombres({ vista: 'bajo' })).toEqual(['Arroz', 'Café']);
    expect(await nombres({ vista: 'negativo' })).toEqual(['Bebida']);
    const pasada = await pagina({ porPagina: 3, pagina: 9 });
    expect(pasada.pagina).toBe(2);
    expect(pasada.filas.map((f) => f.producto.nombre)).toEqual(['Té']);
  });

  it('ordena y filtra por columna, y suma la plata de todo lo que calza y no solo de la página', async () => {
    await conStock('Zapallo', 10, { costo: 100 });
    await conStock('Arroz', 3, { stockMinimo: 5, costo: 200 });
    await conStock('Bebida', -2, { costo: 300 });
    await conStock('Azúcar', 0);

    expect(await nombres({ orden: 'nombre' })).toEqual(['Arroz', 'Azúcar', 'Bebida', 'Zapallo']);
    expect(await nombres({ orden: 'stock', sentido: 'baja' })).toEqual(['Zapallo', 'Arroz', 'Azúcar', 'Bebida']);
    expect(await nombres({ rangos: 'stock:1:' })).toEqual(['Arroz', 'Zapallo']);
    const una = await pagina({ rangos: 'stock:1:', orden: 'plata', sentido: 'baja', porPagina: 1 });
    expect(una.filas.map((f) => f.producto.nombre)).toEqual(['Zapallo']);
    expect(una).toMatchObject({ total: 2, paginas: 2, plata: 1600 });
    expect((await http.get('/inventario/stock/pagina?orden=tenant_id')).status).toBe(400);
  });

  it('busca como la pantalla de Stock: sin tildes, por código con una palabra, y sin la categoría', async () => {
    await conStock('Azúcar IANSA 1 kg', 5, { codigo: '7801234500012', categoria: 'Abarrotes' });
    await conStock('Cerveza lata', 5, { categoria: 'Cervezas' });

    expect(await nombres({ buscar: 'AZUCAR' })).toEqual(['Azúcar IANSA 1 kg']);
    expect(await nombres({ buscar: '345' })).toEqual(['Azúcar IANSA 1 kg']);
    expect(await nombres({ buscar: 'azucar 345' })).toEqual([]);
    // En Stock la categoría no se busca, como antes en la pantalla.
    expect(await nombres({ buscar: 'abarrotes' })).toEqual([]);
    expect((await pagina({ buscar: 'cerveza' })).resumen.fichas).toBe(2);
  });

  it('las fichas de un producto desactivado siguen en la lista, como antes', async () => {
    const id = await conStock('Azúcar vieja', 4);
    expect((await http.post(`/productos/${id}/desactivar`)).status).toBe(201);

    const { filas } = await pagina();
    expect(filas.map((f) => [f.producto.nombre, f.producto.activo])).toEqual([['Azúcar vieja', false]]);
  });

  it('valida lo que se pide, y "pagina" no se confunde con el id de un producto', async () => {
    expect((await http.get('/inventario/stock/pagina?vista=otra')).status).toBe(400);
    expect((await http.get('/inventario/stock/pagina?porPagina=500')).status).toBe(400);
    expect((await http.get('/inventario/stock/pagina')).status).toBe(200);
  });

  describe('con dos locales', () => {
    async function tenantConDosLocales(): Promise<void> {
      await app.get(DataSource).query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-multilocal', 'botilleria', 'inicio', 'activo', 9)
         ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
        [TENANT_ID_PRUEBA],
      );
    }

    function enLocal(sucursalId: string) {
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
      return (url: string) =>
        request(app.getHttpServer() as Parameters<typeof request>[0])
          .get(url)
          .set('X-Tenant', TENANT_ID_PRUEBA)
          .set('X-Sucursal', sucursalId)
          .set('Authorization', `Bearer ${token}`);
    }

    it('cada local ve sus fichas, y "Todos los locales" las suma por producto, con el mínimo sumado', async () => {
      await tenantConDosLocales();
      const norte = (await http.post('/sucursales').send({ nombre: 'Sucursal Norte' })).body as { id: string };
      const arroz = await conStock('Arroz', 0, { stockMinimo: 4, costo: 100 });
      const db = app.get(DataSource);
      // 3 en un local y 2 en el otro: cada uno bajo su mínimo de 4, el negocio (5 contra 8) también.
      await db.query(
        `UPDATE inventario_stocks SET saldo_actual = CASE WHEN sucursal_id = $2 THEN 2 ELSE 3 END WHERE producto_id = $1`,
        [arroz, norte.id],
      );

      const delNorte = (await enLocal(norte.id)('/inventario/stock/pagina')).body as Pagina;
      const deTodos = (await enLocal('consolidado')('/inventario/stock/pagina')).body as Pagina;

      expect(delNorte.filas[0].stock).toMatchObject({ cantidad: 2, stockMinimo: 4, bajoMinimo: true });
      expect(deTodos.filas).toHaveLength(1);
      expect(deTodos.filas[0].stock).toMatchObject({ cantidad: 5, stockMinimo: 8, bajoMinimo: true });
      expect(deTodos.resumen).toMatchObject({ fichas: 1, plata: 500, bajo: 1 });
    });
  });
});
