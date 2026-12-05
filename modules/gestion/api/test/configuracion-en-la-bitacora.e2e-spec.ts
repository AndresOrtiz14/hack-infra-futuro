import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas, sembrarConfiguracionDePruebas } from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

/**
 * CONFIGURACIÓN EN LA BITÁCORA (auditoría 19-10-2026). Cambiar el RUT no
 * dejaba rastro. El horario del alcohol que también se anotaba acá salió del
 * sistema el 24-10-2026.
 */
describe('Configuración en la bitácora', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let dataSource: DataSource;

  beforeAll(async () => {
    const entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(dataSource);
  });

  const filas = async (): Promise<Array<{ que: string; detalle: string }>> =>
    dataSource.query(`SELECT que, detalle FROM identidad_auditoria WHERE tenant_id = $1 AND que LIKE 'config.%' ORDER BY occurred_on`, [
      TENANT_ID_PRUEBA,
    ]);

  it('la configuración ya no trae el horario del alcohol', async () => {
    const config = await http.get('/configuracion');
    expect(config.status).toBe(200);
    expect(config.body).not.toHaveProperty('alcoholDesde');
    expect(config.body).not.toHaveProperty('alcoholPorDia');
  });

  it('cambiar los datos del negocio queda en la bitácora', async () => {
    await http.patch('/configuracion/negocio').send({ telefono: '912345678', giro: 'Almacén' });
    expect(await filas()).toEqual([{ que: 'config.negocio', detalle: 'Cambió los datos del negocio: teléfono, giro' }]);
  });
});
