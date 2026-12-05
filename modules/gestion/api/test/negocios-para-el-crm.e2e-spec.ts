/**
 * LO QUE EL CRM LEE DE HIGESTIO, de punta a punta: sin la llave no sale nada, y
 * con ella salen los negocios con lo justo.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';

const LLAVE = 'una-llave-de-prueba-de-mas-de-32-letras';
const cuerpo = <T,>(respuesta: { body: unknown }): T => respuesta.body as T;

describe('lo que el CRM lee de HiGestio — E2E', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  const antes = process.env.CRM_LLAVE;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });
  beforeEach(async () => {
    await limpiarTablas(app);
    process.env.CRM_LLAVE = LLAVE;
  });
  afterAll(async () => {
    if (antes === undefined) delete process.env.CRM_LLAVE;
    else process.env.CRM_LLAVE = antes;
    await cerrarApp(app);
  });

  /** Como llama el CRM: sin sesión y sin decir de qué negocio es. */
  const leer = (llave?: string) => {
    const pedido = request(app.getHttpServer() as Parameters<typeof request>[0]).get('/crm/negocios');
    return llave === undefined ? pedido : pedido.set('x-llave-del-crm', llave);
  };

  it('con la llave entrega los negocios registrados, sin pagos ni tarjetas', async () => {
    const alta = await http.post('/tenants').send({
      nombre: 'Almacén de la Esquina',
      subdominio: `esquina${Math.random().toString(36).slice(2, 8)}`,
      rubro: 'almacen',
      email: 'rosa@laesquina.cl',
    });
    expect(alta.status).toBe(201);

    const respuesta = await leer(LLAVE);
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers['cache-control']).toBe('no-store');
    const negocio = cuerpo<Array<Record<string, unknown>>>(respuesta).find((n) => n.id === cuerpo<{ id: string }>(alta).id);
    expect(negocio).toMatchObject({
      nombre: 'Almacén de la Esquina', rubro: 'almacen', estado: 'trial', productos: 0, ventas: 0, ultimaVenta: null, correoDueno: 'rosa@laesquina.cl',
    });
    expect(Object.keys(negocio ?? {}).sort()).toEqual([
      'correoConfirmado', 'correoDueno', 'creadoEl', 'estado', 'id', 'nombre', 'pagadoHasta', 'productos', 'pruebaHasta', 'rubro', 'ultimaVenta', 'ventas',
    ]);
  });

  it('sin la llave, o con otra, no entrega nada', async () => {
    for (const llave of [undefined, '', 'otra', LLAVE.replace('u', 'x')]) {
      const respuesta = await leer(llave);
      expect(respuesta.status).toBe(401);
      expect(cuerpo<{ code: string }>(respuesta).code).toBe('LLAVE_DEL_CRM_INVALIDA');
    }
  });

  it('sin configurar, o con una llave corta, está apagada', async () => {
    delete process.env.CRM_LLAVE;
    expect((await leer('')).status).toBe(503);
    process.env.CRM_LLAVE = 'corta';
    expect((await leer('corta')).status).toBe(503);
  });

  it('la llave del CRM no abre la consola', async () => {
    const respuesta = await request(app.getHttpServer() as Parameters<typeof request>[0]).get('/plataforma/negocios').set('x-llave-del-crm', LLAVE);
    expect(respuesta.status).toBe(401);
  });
});
