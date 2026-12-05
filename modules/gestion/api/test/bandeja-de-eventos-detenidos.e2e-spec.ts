/**
 * LA BANDEJA DE EVENTOS DETENIDOS Y LA REPARACIÓN DEL NEGOCIO SE PUEDEN ABRIR.
 *
 * Las dos rutas existían, estaban documentadas y respondían 403 a todos,
 * también al dueño: no declaraban módulo ni decían que eran libres, y el
 * `ModuloGuard` niega toda ruta que no dice a qué módulo pertenece. Las
 * pruebas de cada controlador miran que la declaración esté; acá se prueba lo
 * que importa, con la aplicación entera y sus guardias de verdad: que el
 * administrador entra y que un empleado sigue sin entrar.
 *
 * En producción había nueve eventos detenidos (ventas que no sacaron boleta
 * porque ese día no había folios) que solo se veían mirando la base.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas, tokenDeUsuarioCon } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';

describe('Bandeja de eventos detenidos y reparación del negocio — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Un empleado REAL con todos los módulos que se quiera, pero sin ser administrador. */
  const comoEmpleado = async (metodo: 'get' | 'post', url: string) => {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, {
      esAdmin: false,
      modulos: ['ventas', 'config', 'inventario', 'gastos'],
    });
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    return request(servidor)
      [metodo](url)
      .set('X-Tenant', entorno.tenantId)
      .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
      .set('Authorization', `Bearer ${token}`);
  };

  /** Deja un evento detenido del negocio de pruebas, como los deja el despachador al rendirse. */
  async function sembrarEventoDetenido(): Promise<string> {
    const filas: Array<{ id: string }> = await app.get(DataSource).query(
      `INSERT INTO outbox_events (id, tenant_id, aggregate_id, event_name, payload, occurred_on, attempts, last_error, fracasado_en)
       VALUES (gen_random_uuid(), $1, gen_random_uuid(), 'comprobante.emitido', '{}'::jsonb, now(), 10,
               'No quedan folios vigentes de boleta (DTE 39)', now())
       RETURNING id`,
      [entorno.tenantId],
    );
    return filas[0].id;
  }

  describe('GET /outbox/fracasados', () => {
    it('el administrador ve los eventos detenidos de su negocio', async () => {
      const id = await sembrarEventoDetenido();

      const res = await entorno.http.get('/outbox/fracasados').expect(200);

      const lista = res.body as Array<{ id: string }>;
      expect(lista.map((evento) => evento.id)).toEqual([id]);
    });

    it('un empleado no, aunque tenga todos los módulos', async () => {
      const res = await comoEmpleado('get', '/outbox/fracasados');

      expect(res.status).toBe(403);
      expect((res.body as { message: string }).message).toBe('Se requiere rol de administrador');
    });
  });

  describe('POST /outbox/fracasados/:id/reencolar', () => {
    it('el administrador devuelve el evento a la fila', async () => {
      const id = await sembrarEventoDetenido();

      const res = await entorno.http.post(`/outbox/fracasados/${id}/reencolar`);

      expect(res.status).toBeLessThan(300);
      const filas: Array<{ fracasado_en: Date | null; attempts: number }> = await app
        .get(DataSource)
        .query(`SELECT fracasado_en, attempts FROM outbox_events WHERE id = $1`, [id]);
      expect(filas[0].fracasado_en).toBeNull();
      expect(filas[0].attempts).toBe(0);
    });

    it('un empleado no', async () => {
      const id = await sembrarEventoDetenido();

      const res = await comoEmpleado('post', `/outbox/fracasados/${id}/reencolar`);

      expect(res.status).toBe(403);
    });
  });

  describe('POST /tenants/:id/reparacion', () => {
    it('al administrador ya no lo frena el guardia de módulos', async () => {
      const res = await entorno.http.post(`/tenants/${entorno.tenantId}/reparacion`);

      // El negocio de pruebas no existe en la tabla de negocios, así que el caso
      // de uso responde que no lo encuentra. Eso es justo lo que se quiere ver:
      // que la petición LLEGA al caso de uso. Antes no pasaba del guardia (403).
      expect(res.status).toBe(404);
    });

    it('un empleado no', async () => {
      const res = await comoEmpleado('post', `/tenants/${entorno.tenantId}/reparacion`);

      expect(res.status).toBe(403);
      expect((res.body as { message: string }).message).toBe('Se requiere rol de administrador');
    });
  });
});
