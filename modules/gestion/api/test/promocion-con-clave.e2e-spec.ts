/**
 * UNA PROMO DE MÁS DE LA MITAD PIDE LA CLAVE DE UN ADMINISTRADOR Y QUEDA EN LA
 * BITÁCORA (#29 de la lista del 29-11), de punta a punta: el controller, el
 * caso de uso y la fila de `identidad_auditoria`.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  CLAVE_DE_ADMIN_E2E,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  limpiarTablas,
} from './utils/app-de-pruebas';

describe('Promoción de más de la mitad con clave — E2E HTTP', () => {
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

  async function filas(que: string): Promise<Array<{ detalle: string }>> {
    return app
      .get(DataSource)
      .query(`SELECT detalle FROM identidad_auditoria WHERE tenant_id = $1 AND que = $2`, [entorno.tenantId, que]);
  }

  async function cerveza(): Promise<string> {
    const r = await http.post('/productos').send({ nombre: 'Cerveza lata', precio: 1000, tasaIva: '19' });
    expect(r.status).toBe(201);
    return (r.body as { id: string }).id;
  }

  it('un 100% sin clave rebota con PROMOCION_PIDE_CLAVE; con la clave se guarda y queda en la bitácora', async () => {
    const productoId = await cerveza();
    const gratis = { productoId, nombre: 'Gratis', tipo: 'porcentaje', porcentaje: 100 };

    const sinClave = await http.post('/promociones').send(gratis);
    expect(sinClave.status).toBe(409);
    expect((sinClave.body as { code: string }).code).toBe('PROMOCION_PIDE_CLAVE');

    const claveMala = await http.post('/promociones').send({ ...gratis, clave: 'no-es' });
    expect((claveMala.body as { code: string }).code).toBe('CLAVE_INCORRECTA');
    expect((await http.get('/promociones')).body).toEqual([]);

    const conClave = await http.post('/promociones').send({ ...gratis, clave: CLAVE_DE_ADMIN_E2E });
    expect(conClave.status).toBe(201);
    expect(conClave.body).toMatchObject({ rebaja: 100, conClave: true });
    const bitacora = await filas('promocion.con-clave');
    expect(bitacora).toHaveLength(1);
    expect(bitacora[0].detalle).toContain('"Gratis", que rebaja 100%');
  });

  it('la de todos los días no pide nada ni ensucia la bitácora; prenderla de nuevo tampoco', async () => {
    const productoId = await cerveza();

    const veinte = await http.post('/promociones').send({ productoId, nombre: '20%', tipo: 'porcentaje', porcentaje: 20 });
    expect(veinte.status).toBe(201);
    const id = (veinte.body as { id: string }).id;
    expect((await http.patch(`/promociones/${id}/estado`).send({ activa: false })).status).toBe(200);
    expect((await http.patch(`/promociones/${id}/estado`).send({ activa: true })).status).toBe(200);

    expect(await filas('promocion.con-clave')).toEqual([]);
    expect(await filas('promocion.prendida-con-clave')).toEqual([]);
  });

  it('prender de nuevo una de más de la mitad pide la clave, y con ella queda en la bitácora', async () => {
    const productoId = await cerveza();
    const creada = await http
      .post('/promociones')
      .send({ productoId, nombre: '3 x $1.000', tipo: 'llevando', cantidad: 3, precio: 1000, clave: CLAVE_DE_ADMIN_E2E });
    const id = (creada.body as { id: string }).id;
    await http.patch(`/promociones/${id}/estado`).send({ activa: false });

    const sinClave = await http.patch(`/promociones/${id}/estado`).send({ activa: true });
    expect((sinClave.body as { code: string }).code).toBe('PROMOCION_PIDE_CLAVE');
    const conClave = await http.patch(`/promociones/${id}/estado`).send({ activa: true, clave: CLAVE_DE_ADMIN_E2E });
    expect(conClave.status).toBe(200);

    expect(await filas('promocion.prendida-con-clave')).toHaveLength(1);
  });
});
