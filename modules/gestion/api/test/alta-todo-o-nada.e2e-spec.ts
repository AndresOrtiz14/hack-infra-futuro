import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';

/**
 * EL ALTA, TODO O NADA (auditoría 19-10-2026). El negocio se guardaba primero
 * y su configuración, su local y su primer usuario después, cada uno por su
 * lado: si el último fallaba, quedaba un negocio con el subdominio tomado y sin
 * nadie que pudiera entrar, y quien se registraba no podía volver a intentar.
 */
describe('el alta del negocio, todo o nada', () => {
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
  });

  it('si el primer usuario no se puede crear, no queda nada y el subdominio sigue libre', async () => {
    const subdominio = `almacen${Math.random().toString(36).slice(2, 8)}`;
    const fallida = await http.post('/tenants').send({
      nombre: 'Almacén Rosa',
      subdominio,
      rubro: 'generico',
      // Un usuario con espacio no vale: falla al crear el primer usuario, que
      // es lo último del alta.
      admin: { username: 'rosa maria', password: 'Mostrador.Norte.2026' },
    });
    expect(fallida.status).toBeGreaterThanOrEqual(400);

    const quedo: Array<{ n: number }> = await dataSource.query(
      `SELECT count(*)::int AS n FROM tenancy_tenants WHERE subdominio = $1`,
      [subdominio],
    );
    expect(quedo[0].n).toBe(0);
    const eventos: Array<{ n: number }> = await dataSource.query(
      `SELECT count(*)::int AS n FROM outbox_events WHERE event_name = 'tenant.creado' AND published_at IS NULL`,
    );
    expect(eventos[0].n).toBe(0);

    const otraVez = await http.post('/tenants').send({
      nombre: 'Almacén Rosa',
      subdominio,
      rubro: 'generico',
      admin: { username: 'rosa', password: 'Mostrador.Norte.2026' },
    });
    expect(otraVez.status).toBe(201);
  });
});
