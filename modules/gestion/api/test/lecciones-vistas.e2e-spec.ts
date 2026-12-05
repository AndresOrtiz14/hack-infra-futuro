import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas, tokenDeUsuarioCon } from './utils/app-de-pruebas';

/**
 * LAS LECCIONES DE "APRENDE A USARLO" QUE CADA UNO VIO, EN EL SERVIDOR
 * (auditoría 19-10-2026): antes solo en el navegador, y en otro equipo la
 * persona volvía a verlas todas como nuevas.
 */
describe('las lecciones que cada persona vio', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  it('cada persona, incluso sin ser administradora, anota y lee las suyas', async () => {
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    const cajera = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos: ['ventas'] });
    const conCajera = (r: request.Test) => r.set('X-Tenant', entorno.tenantId).set('Authorization', `Bearer ${cajera}`);

    expect((await conCajera(request(servidor).get('/usuarios/mis-lecciones'))).body).toEqual([]);
    const anotada = await conCajera(request(servidor).post('/usuarios/mis-lecciones')).send({ parte: 'caja' });
    expect(anotada.status).toBe(201);
    expect(anotada.body).toEqual(['caja']);
    await conCajera(request(servidor).post('/usuarios/mis-lecciones')).send({ parte: 'caja' });
    expect((await conCajera(request(servidor).get('/usuarios/mis-lecciones'))).body).toEqual(['caja']);

    // Las del dueño son otras.
    expect((await entorno.http.get('/usuarios/mis-lecciones')).body).toEqual([]);
  });

  it('un nombre de lección raro no entra', async () => {
    expect((await entorno.http.post('/usuarios/mis-lecciones').send({ parte: 'DROP TABLE' })).status).toBe(400);
  });
});
