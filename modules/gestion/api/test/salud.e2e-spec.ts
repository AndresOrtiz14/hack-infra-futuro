/**
 * Suite de humo de la infraestructura de integración (E2E HTTP): demuestra
 * que la app Nest real (AppModule completo, Postgres real vía TypeORM,
 * TenantMiddleware, ValidationPipe, ErrorDeNegocioFilter — el mismo stack
 * que arma `src/main.ts`) arranca de punta a punta contra `gestio_test`.
 *
 * Esta es la PLANTILLA DE ESTILO para los suites por módulo que vengan
 * después: mismo patrón de `beforeAll`/`beforeEach`/`afterAll`, un comentario
 * `// MÉTODO /ruta — qué se prueba` encima de cada test, y uso de
 * `entorno.http` (nunca `request(app)` a mano) para que el header `X-Tenant`
 * siempre vaya seteado.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, firmarTokenDePruebas, limpiarTablas, tokenDeAdminDe } from './utils/app-de-pruebas';

describe('Salud de la app (smoke test E2E)', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  // Aísla cada test: la suite completa comparte una sola app/conexión (más
  // rápido que levantar Nest en cada test), pero arranca con las tablas
  // vacías siempre.
  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  // GET /productos — con el tenant recién truncado (sin productos), la app
  // responde 200 con un array vacío en vez de un error: confirma que el
  // TenantMiddleware, la conexión a Postgres y el caso de uso completo
  // funcionan de punta a punta sin ninguna precondición de datos.
  it('GET /productos responde 200 con un array vacío cuando el tenant no tiene productos', async () => {
    const respuesta = await http.get('/productos');

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual([]);
  });

  // GET /clientes/contraparte (sin ?rut) — otro endpoint sin precondiciones:
  // si el tenant todavía no sembró su Consumidor Final, resuelve a `null`
  // (200), no a un error 404/500.
  it('GET /clientes/contraparte sin rut responde 200 (sin cuerpo si el tenant no sembró el Consumidor Final)', async () => {
    const respuesta = await http.get('/clientes/contraparte');

    expect(respuesta.status).toBe(200);
    // El caso de uso devuelve `null`; Nest, para un handler que retorna
    // null/undefined, termina la respuesta sin escribir cuerpo (no manda el
    // JSON literal "null") — supertest, al no poder parsear un body vacío
    // como JSON, expone `.body` como `{}`. Es el comportamiento real, no un
    // artefacto de la infra de test.
    expect(respuesta.text).toBe('');
    expect(respuesta.body).toEqual({});
  });

  // POST /productos + GET /productos con otro X-Tenant — demuestra el patrón
  // de aislamiento multi-tenant que van a necesitar los suites por módulo: un
  // producto creado para un tenant no se filtra a otro tenant, aunque
  // compartan la misma base de datos física.
  it('un producto creado para un tenant no aparece al listar con otro X-Tenant', async () => {
    const otroTenantId = '00000000-0000-4000-8000-000000000002';

    const creado = await http.post('/productos').send({
      nombre: 'Cerveza Cristal 1L',
      precio: 2490,
      tasaIva: '19',
    });
    expect(creado.status).toBe(201);

    const listaTenantOriginal = await http.get('/productos');
    expect(listaTenantOriginal.body).toHaveLength(1);
    expect(listaTenantOriginal.body[0]).toMatchObject({ nombre: 'Cerveza Cristal 1L', precio: 2490 });

    // Mismo servidor, otro X-Tenant: se arma a mano acá (en vez de con
    // `entorno.http`, que ya trae fijo el tenant por defecto) porque este es
    // el único test de la suite que necesita un segundo tenant.
    const respuestaOtroTenant = await request(app.getHttpServer())
      .get('/productos')
      .set('X-Tenant', otroTenantId)
      .set('Authorization', `Bearer ${await tokenDeAdminDe(app, otroTenantId)}`);

    expect(respuestaOtroTenant.status).toBe(200);
    expect(respuestaOtroTenant.body).toEqual([]);
  });
});
