import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';
import { EmisorDeSesiones } from '../src/modules/soporte/identidad/infrastructure/nest/emisor-de-sesiones';

/**
 * "SALIR" CIERRA LA SESIÓN EN EL SERVIDOR (auditoría 19-10-2026). Antes solo
 * borraba los tokens del navegador, y la renovación copiada seguía sirviendo
 * por días.
 */
describe('salir cierra la sesión', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = (await crearAppDePruebas()).app;
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];
  const sesion = (ahora: Date) =>
    app.get(EmisorDeSesiones).emitir(
      { usuarioId: USUARIO_ID_PRUEBA, tenantId: TENANT_ID_PRUEBA, esAdmin: true, modulos: [], sucursalId: null },
      ahora,
    );
  const renovar = (refreshToken: string) => request(servidor()).post('/auth/refresh').send({ refreshToken });

  it('después de salir, la renovación de esa sesión ya no sirve; la de otro equipo sí', async () => {
    const enEsteEquipo = sesion(new Date());
    const enOtroEquipo = sesion(new Date(Date.now() - 60_000));
    expect((await renovar(enEsteEquipo.refreshToken)).status).toBe(200);

    const salida = await request(servidor()).post('/auth/salir').send({ refreshToken: enEsteEquipo.refreshToken });
    expect(salida.status).toBe(204);

    const despues = await renovar(enEsteEquipo.refreshToken);
    expect(despues.status).toBe(401);
    expect((await renovar(enOtroEquipo.refreshToken)).status).toBe(200);
  });

  it('salir con una renovación que no vale contesta igual, sin error', async () => {
    expect((await request(servidor()).post('/auth/salir').send({ refreshToken: 'cualquier-cosa' })).status).toBe(204);
  });
});
