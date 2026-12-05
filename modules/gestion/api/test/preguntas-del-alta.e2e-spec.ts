import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { LasRespuestasDelAlta1786600000000 } from '../src/shared/infrastructure/nest/migrations/1786600000000-LasRespuestasDelAlta';

/**
 * LAS PREGUNTAS DEL ALTA (24-10-2026). El que se registra contesta Sí o No a
 * lo que hace, y eso decide con qué módulos nace su negocio. Lo de un plan más
 * grande que el suyo no se enciende.
 */
describe('las preguntas del alta', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const CLAVE = 'Mostrador.Norte.2026';

  beforeAll(async () => {
    const entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  async function altaYConfiguracion(cuerpo: Record<string, unknown>) {
    const servidor = app.getHttpServer();
    const alta = await request(servidor)
      .post('/tenants')
      .send({ nombre: 'La Esquina', admin: { password: CLAVE }, ...cuerpo });
    expect(alta.status).toBe(201);
    const { id } = alta.body as { id: string };
    const sesion = await request(servidor)
      .post('/auth/login')
      .set('X-Tenant', id)
      .send({ username: 'admin', password: CLAVE });
    expect(sesion.status).toBe(200);
    const { accessToken } = sesion.body as { accessToken: string };
    const config = await request(servidor)
      .get('/configuracion')
      .set('X-Tenant', id)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(config.status).toBe(200);
    return config.body as { modulosActivos: string[]; respuestasDelAlta: Record<string, boolean> | null };
  }

  it('se pueden pedir sin sesión, con lo que marca cada tipo de negocio', async () => {
    const respuesta = await request(app.getHttpServer()).get('/tenants/preguntas-del-alta');
    const cuerpo = respuesta.body as {
      preguntas: Array<{ clave: string }>;
      tipos: Array<{ codigo: string; rubro: string; marcadas: Record<string, boolean> }>;
      modulos: Record<string, unknown>;
    };

    expect(respuesta.status).toBe(200);
    expect(cuerpo.preguntas.map((p) => p.clave)).toContain('fiado');
    expect(cuerpo.tipos.find((t) => t.codigo === 'botilleria')?.marcadas.envases).toBe(true);
    expect(cuerpo.tipos.find((t) => t.codigo === 'otro')?.rubro).toBe('almacen');
    expect(cuerpo.modulos.vencimientos).toEqual({ nombre: 'Vencimientos', planMinimo: 'inicio', requiere: ['inventario'] });
  });

  it('el negocio nace con lo que contestó, y las promociones también se encienden', async () => {
    const config = await altaYConfiguracion({
      subdominio: 'esquinainicio',
      rubro: 'botilleria',
      plan: 'inicio',
      // Fía, no lleva caja, y dice que hace promociones.
      respuestas: { fiado: true, caja: false, promociones: true },
    });

    expect(config.modulosActivos).toEqual(expect.arrayContaining(['clientes', 'cuenta_corriente', 'inventario', 'promociones']));
    expect(config.modulosActivos).not.toContain('tesoreria');
    expect(config.respuestasDelAlta).toMatchObject({ fiado: true, caja: false, promociones: true });
  });

  it('lo que antes era de Pyme se enciende en el plan único si contestó con Sí', async () => {
    const config = await altaYConfiguracion({
      subdominio: 'esquinaunico',
      rubro: 'almacen',
      plan: 'inicio',
      respuestas: { encargos: true, recargas: true, variosLocales: true },
    });

    expect(config.modulosActivos).toEqual(
      expect.arrayContaining(['encargos', 'servicios_terceros', 'traspasos', 'reportes', 'auditoria']),
    );
  });

  it('el que dice que emite no nace con la emisión encendida: espera el certificado y los folios', async () => {
    const config = await altaYConfiguracion({
      subdominio: 'esquinaemite',
      rubro: 'almacen',
      respuestas: { emite: true },
    });

    expect(config.modulosActivos).toContain('notas_credito');
    expect(config.modulosActivos).not.toContain('fiscal');
    expect(config.respuestasDelAlta?.emite).toBe(true);
  });

  it('sin respuestas nace como antes, con lo que su rubro deja marcado, y sin respuestas guardadas', async () => {
    const config = await altaYConfiguracion({ subdominio: 'esquinasin', rubro: 'almacen' });

    expect(config.modulosActivos).toEqual(expect.arrayContaining(['clientes', 'cuenta_corriente', 'inventario']));
    expect(config.respuestasDelAlta).toBeNull();
  });

  it('la migración agrega la columna y el down la saca', async () => {
    const migracion = new LasRespuestasDelAlta1786600000000();
    const runner = dataSource.createQueryRunner();
    const hayColumna = async () => {
      const filas: unknown[] = await dataSource.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_name = 'tenancy_configuraciones' AND column_name = 'respuestas_del_alta'`,
      );
      return filas.length === 1;
    };
    try {
      await migracion.down(runner);
      expect(await hayColumna()).toBe(false);
      await migracion.up(runner);
      expect(await hayColumna()).toBe(true);
    } finally {
      await runner.release();
    }
  });
});
