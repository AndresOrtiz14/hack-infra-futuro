/**
 * EL DICCIONARIO DE CÓDIGOS DE BARRAS ES DE TODOS: UN NEGOCIO NO LO REESCRIBE.
 *
 * `codigos_barras` es compartido entre negocios a propósito (el nombre público
 * de un producto, nada más). Pero cualquier negocio con Inventario o Ventas
 * podía cambiarle a todos los demás el nombre que aparece al escanear un EAN
 * que vino de Open Food Facts, que son casi todos los del diccionario.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas, tokenDeAdminDe } from './utils/app-de-pruebas';

const EAN = '7802800716357';
const OTRO_NEGOCIO = '00000000-0000-4000-8000-0000000000c3';

describe('El diccionario compartido de códigos de barras — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
  });

  beforeEach(async () => {
    await limpiarTablas(app, ['codigos_barras']);
    // Como lo dejó la siembra desde Open Food Facts.
    await app
      .get(DataSource)
      .query(
        `INSERT INTO codigos_barras (ean, nombre, marca, fuente, veces_usado, actualizado_en)
         VALUES ($1, 'Leche entera Colun 1L', 'Colun', 'off', 0, now())`,
        [EAN],
      );
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  it('un negocio manda otro nombre para un EAN conocido y los demás siguen viendo el de siempre', async () => {
    const registro = await entorno.http.post('/codigos-barras').send({ ean: EAN, nombre: 'NOMBRE INVENTADO' });
    expect(registro.status).toBe(204);

    const token = await tokenDeAdminDe(app, OTRO_NEGOCIO);
    const loQueVeOtro = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .get(`/codigos-barras/${EAN}`)
      .set('Authorization', `Bearer ${token}`);

    expect(loQueVeOtro.status).toBe(200);
    expect(loQueVeOtro.body).toMatchObject({ nombre: 'Leche entera Colun 1L', marca: 'Colun', fuente: 'off', vecesUsado: 1 });
  });
});
