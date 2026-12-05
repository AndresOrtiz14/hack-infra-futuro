/**
 * LA LISTA DE PRODUCTOS DE A UNA PÁGINA, CONTRA POSTGRES (26-11-2026).
 *
 * `GET /productos/pagina` busca en SQL lo que antes buscaba la pantalla en el
 * navegador. Estos casos son los de `domain/busqueda-de-productos.spec.ts`
 * corridos contra la base de verdad: si el `translate`, el `LIKE` o el orden
 * de la consulta no encuentran lo mismo que la regla, el comerciante deja de
 * ver productos que tiene y los carga de nuevo.
 *
 * `GET /productos` (la lista entera, que usa el mostrador) no cambia: la cubre
 * `catalogo.e2e-spec.ts`.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearProductoUseCase } from '@modules/catalogo/application/producto/crear-producto.use-case';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';

describe('Productos de a una página — E2E HTTP', () => {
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

  async function crear(nombre: string, extra: Record<string, unknown> = {}): Promise<string> {
    const respuesta = await http
      .post('/productos')
      .send({ nombre, precio: 1000, tasaIva: '19', ...extra });
    expect(respuesta.status).toBe(201);
    return (respuesta.body as { id: string }).id;
  }

  async function pagina(query: Record<string, string | number> = {}) {
    const params = new URLSearchParams(Object.entries(query).map(([k, v]): [string, string] => [k, String(v)]));
    const respuesta = await http.get(`/productos/pagina?${params.toString()}`);
    expect(respuesta.status).toBe(200);
    return respuesta.body as {
      productos: Array<{ id: string; nombre: string; activo: boolean; costo: number | null }>;
      pagina: number;
      porPagina: number;
      paginas: number;
      total: number;
      activos: number;
      inactivos: number;
    };
  }

  const nombres = async (query: Record<string, string | number>) =>
    (await pagina(query)).productos.map((p) => p.nombre);

  it('corta en páginas en orden alfabético, sin tildes ni mayúsculas, y dice cuántas hay', async () => {
    for (const nombre of ['Zapallo', 'ÁCIDO CÍTRICO', 'azúcar', 'Agua mineral', 'Bebida'])
      await crear(nombre);

    const primera = await pagina({ porPagina: 2 });
    const segunda = await pagina({ porPagina: 2, pagina: 2 });
    const pasada = await pagina({ porPagina: 2, pagina: 99 });

    expect(primera.productos.map((p) => p.nombre)).toEqual(['ÁCIDO CÍTRICO', 'Agua mineral']);
    expect(primera).toMatchObject({
      pagina: 1,
      porPagina: 2,
      paginas: 3,
      total: 5,
      activos: 5,
      inactivos: 0,
    });
    expect(segunda.productos.map((p) => p.nombre)).toEqual(['azúcar', 'Bebida']);
    expect(pasada.pagina).toBe(3);
    expect(pasada.productos.map((p) => p.nombre)).toEqual(['Zapallo']);
  });

  it('ordena y filtra por columna igual que la regla: el dato que falta al final, y los números en su rango', async () => {
    await crear('Aceite', { precio: 3290, costo: 2500, categoria: 'Abarrotes', codigo: '7801' });
    await crear('Pan', { precio: 2190, costo: 1300, tasaIva: '0', categoria: 'Ábaco' });
    await crear('Agua', { precio: 890 });
    await crear('Azúcar', { precio: 1490, costo: 1260 });

    expect(await nombres({ orden: 'precio', sentido: 'baja' })).toEqual(['Aceite', 'Pan', 'Azúcar', 'Agua']);
    expect(await nombres({ orden: 'costo', sentido: 'baja' })).toEqual(['Aceite', 'Pan', 'Azúcar', 'Agua']);
    expect(await nombres({ orden: 'costo' })).toEqual(['Azúcar', 'Pan', 'Aceite', 'Agua']);
    expect(await nombres({ orden: 'categoria' })).toEqual(['Pan', 'Aceite', 'Agua', 'Azúcar']);
    expect(await nombres({ orden: 'codigo', sentido: 'baja' })).toEqual(['Aceite', 'Agua', 'Azúcar', 'Pan']);
    // Azúcar: neto 1252, costo 1260 = -1 %. Aceite 11 %. Pan exento 68 %.
    expect(await nombres({ orden: 'margen' })).toEqual(['Azúcar', 'Aceite', 'Pan', 'Agua']);
    expect(await nombres({ rangos: 'margen:-1:11' })).toEqual(['Aceite', 'Azúcar']);
    expect(await pagina({ rangos: 'precio:1000:2500', porPagina: 1 })).toMatchObject({ total: 2, paginas: 2, activos: 4 });
    expect((await http.get('/productos/pagina?rangos=precio:1;drop')).status).toBe(400);
    expect((await http.get('/productos/pagina?orden=tenant_id')).status).toBe(400);
  });

  it('busca como la pantalla: sin tildes, en cualquier orden, por códigos, SKU, categoría y presentación', async () => {
    const fideos = await crear('Fideos Spaghetti 400 g', {
      codigo: '7801234500012',
      sku: 'fid-400',
      categoria: 'Pastas',
    });
    expect(
      (await http.post(`/productos/${fideos}/codigos`).send({ codigo: '7809999000011' })).status,
    ).toBe(201);
    const cerveza = await crear('Cerveza Royal lata');
    const presentacion = await http.post(`/productos/${cerveza}/presentaciones`).send({
      nombre: 'Six-pack',
      equivalencia: 6,
      codigo: '7805555000017',
      paraVender: true,
      paraComprar: false,
    });
    expect(presentacion.status).toBe(201);
    await crear('AZÚCAR IANSA 1 kg');
    await crear('Pañales Niño G');

    expect(await nombres({ buscar: 'azucar' })).toEqual(['AZÚCAR IANSA 1 kg']);
    expect(await nombres({ buscar: 'nino panales' })).toEqual(['Pañales Niño G']);
    expect(await nombres({ buscar: '400 FIDEOS' })).toEqual(['Fideos Spaghetti 400 g']);
    expect(await nombres({ buscar: '9999000' })).toEqual(['Fideos Spaghetti 400 g']);
    expect(await nombres({ buscar: '7801234500012' })).toEqual(['Fideos Spaghetti 400 g']);
    expect(await nombres({ buscar: 'fid 400' })).toEqual(['Fideos Spaghetti 400 g']);
    expect(await nombres({ buscar: 'pastas' })).toEqual(['Fideos Spaghetti 400 g']);
    expect(await nombres({ buscar: 'six-pack' })).toEqual(['Cerveza Royal lata']);
    expect(await nombres({ buscar: '7805555000017' })).toEqual(['Cerveza Royal lata']);
    // Con dos palabras no se mira el código: el 345 está adentro del de los fideos.
    expect(await nombres({ buscar: '345' })).toEqual(['Fideos Spaghetti 400 g']);
    expect(await nombres({ buscar: 'fideos 345' })).toEqual([]);
  });

  it('lo que escribe la persona no son comodines de SQL', async () => {
    await crear('Arroz');
    await crear('Descuento 10% off');
    await crear('pan_amasado');

    expect(await nombres({ buscar: '%' })).toEqual(['Descuento 10% off']);
    expect(await nombres({ buscar: '_' })).toEqual(['pan_amasado']);
    expect(await nombres({ buscar: '\\' })).toEqual([]);
  });

  it('la categoría filtra escrita de cualquier forma, y salen las categorías como botones', async () => {
    await crear('Leche entera', { categoria: 'Lácteos' });
    await crear('Yogur', { categoria: ' lacteos' });
    await crear('Pan', { categoria: 'Panadería' });
    await crear('Sin estante');

    expect(await nombres({ categoria: 'LACTEOS' })).toEqual(['Leche entera', 'Yogur']);
    expect(await nombres({ categoria: 'lacteos', buscar: 'yogur' })).toEqual(['Yogur']);

    const categorias = await http.get('/productos/categorias');
    expect(categorias.status).toBe(200);
    expect(categorias.body).toEqual(['Lácteos', 'Panadería']);
  });

  it('la pestaña de inactivos, y los números de las dos pestañas no dependen de la búsqueda', async () => {
    await crear('Arroz');
    const viejo = await crear('Azúcar vieja');
    expect((await http.post(`/productos/${viejo}/desactivar`)).status).toBe(201);

    expect(await nombres({ estado: 'inactivos' })).toEqual(['Azúcar vieja']);
    expect(await pagina({ buscar: 'arroz' })).toMatchObject({ total: 1, activos: 1, inactivos: 1 });
  });

  it('no trae ni cuenta productos de otro negocio', async () => {
    await crear('Arroz');
    const otro = '00000000-0000-4000-8000-0000000000aa';
    await TenantContext.run(otro, () =>
      app
        .get(CrearProductoUseCase)
        .execute({ nombre: 'Arroz del vecino', precio: 900, tasaIva: '19' }),
    );

    expect(await pagina({ buscar: 'arroz' })).toMatchObject({ total: 1, activos: 1, inactivos: 0 });
    expect(await nombres({ buscar: 'arroz' })).toEqual(['Arroz']);
  });

  it('valida lo que se pide', async () => {
    expect((await http.get('/productos/pagina?porPagina=500')).status).toBe(400);
    expect((await http.get('/productos/pagina?pagina=0')).status).toBe(400);
    expect((await http.get('/productos/pagina?estado=borrados')).status).toBe(400);
  });

  it('el que no tiene Stock ni Configuración no entra, como al resto del catálogo', async () => {
    // Los permisos salen de la base, no del token: el usuario tiene que existir.
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, {
      esAdmin: false,
      modulos: ['ventas'],
    });
    const conToken = (url: string) =>
      request(app.getHttpServer() as Parameters<typeof request>[0])
        .get(url)
        .set('X-Tenant', entorno.tenantId)
        .set('Authorization', `Bearer ${token}`);

    expect((await conToken('/productos/pagina')).status).toBe(403);
    expect((await conToken('/productos/categorias')).status).toBe(403);
    // El mostrador sigue leyendo la lista entera, como antes.
    expect((await conToken('/productos')).status).toBe(200);
  });

  it('el de Stock la ve con el costo', async () => {
    await crear('Arroz', { costo: 700 });
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, {
      esAdmin: false,
      modulos: ['inventario'],
    });

    const respuesta = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .get('/productos/pagina')
      .set('X-Tenant', entorno.tenantId)
      .set('Authorization', `Bearer ${token}`);

    expect(respuesta.status).toBe(200);
    expect((respuesta.body as { productos: unknown[] }).productos).toEqual([
      expect.objectContaining({ nombre: 'Arroz', costo: 700 }),
    ]);
  });

  describe('GET /productos/:id', () => {
    it('trae un producto aunque esté desactivado, con la forma de la lista', async () => {
      const id = await crear('Azúcar vieja', { costo: 700, categoria: 'Abarrotes' });
      expect((await http.post(`/productos/${id}/desactivar`)).status).toBe(201);

      const respuesta = await http.get(`/productos/${id}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({
        id,
        nombre: 'Azúcar vieja',
        activo: false,
        costo: 700,
        categoria: 'Abarrotes',
      });
    });

    it('un id que no existe o que no es un id contesta 404, no 500', async () => {
      expect((await http.get('/productos/00000000-0000-4000-8000-000000000000')).status).toBe(404);
      expect((await http.get('/productos/no-es-un-id')).status).toBe(404);
    });

    it('no abre el producto de otro negocio', async () => {
      const otro = '00000000-0000-4000-8000-0000000000aa';
      const { id } = await TenantContext.run(otro, () =>
        app.get(CrearProductoUseCase).execute({ nombre: 'Del vecino', precio: 900, tasaIva: '19' }),
      );

      expect((await http.get(`/productos/${id}`)).status).toBe(404);
    });
  });
});
