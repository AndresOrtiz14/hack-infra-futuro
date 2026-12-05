import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';
import { ElDuenoDelNegocio1785910100000 } from '../src/shared/infrastructure/nest/migrations/1785910100000-ElDuenoDelNegocio';

/**
 * EL DUEÑO PROTEGIDO (auditoría 19-10-2026). Cualquier administrador le
 * cambiaba la clave al dueño, le quitaba el rol y cambiaba el correo del
 * negocio. Ahora lo del dueño lo toca solo él, y lo que se hace con las
 * personas queda en la bitácora.
 */
describe('el dueño del negocio', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let dataSource: DataSource;
  let tokenDelOtro: string;
  let idDelOtro: string;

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
    // El usuario de pruebas es el dueño; el otro, un administrador más.
    await dataSource.query(`UPDATE identidad_usuarios SET es_dueno = true WHERE id = $1`, [USUARIO_ID_PRUEBA]);
    tokenDelOtro = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: true });
    const [otro]: Array<{ id: string }> = await dataSource.query(
      `SELECT id FROM identidad_usuarios WHERE tenant_id = $1 AND id <> $2`,
      [TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA],
    );
    idDelOtro = otro.id;
  });

  it('otro administrador no le cambia la clave, ni le quita el rol, ni lo desactiva', async () => {
    const comoElOtro = (r: ReturnType<ClienteDePruebas['patch']>) => r.set('Authorization', `Bearer ${tokenDelOtro}`);

    const clave = await comoElOtro(http.patch(`/usuarios/${USUARIO_ID_PRUEBA}/password`)).send({ password: 'Mostrador.Norte.2026' });
    expect(clave.status).toBe(409);
    expect((clave.body as { code?: string }).code).toBe('SOLO_EL_DUENO_PUEDE');

    expect((await comoElOtro(http.patch(`/usuarios/${USUARIO_ID_PRUEBA}/degradar`))).status).toBe(409);
    expect((await comoElOtro(http.patch(`/usuarios/${USUARIO_ID_PRUEBA}/desactivar`))).status).toBe(409);
    const [dueno]: Array<{ es_admin: boolean; activo: boolean }> = await dataSource.query(
      `SELECT es_admin, activo FROM identidad_usuarios WHERE id = $1`,
      [USUARIO_ID_PRUEBA],
    );
    expect(dueno).toEqual({ es_admin: true, activo: true });
  });

  it('otro administrador no cambia el correo del negocio; el dueño sí', async () => {
    const delOtro = await http
      .patch('/configuracion/negocio')
      .set('Authorization', `Bearer ${tokenDelOtro}`)
      .send({ email: 'otro@negocio.cl' });
    expect(delOtro.status).toBe(409);

    const delDueno = await http.patch('/configuracion/negocio').send({ email: 'dueno@negocio.cl' });
    expect(delDueno.status).toBe(200);
  });

  it('el dueño le cambia la clave al otro y queda en la bitácora, sin la clave', async () => {
    const respuesta = await http.patch(`/usuarios/${idDelOtro}/password`).send({ password: 'Mostrador.Norte.2026' });
    expect(respuesta.status).toBe(200);
    const otorgar = await http.patch(`/usuarios/${idDelOtro}/otorgar-modulos`).send({ modulos: ['ventas'] });
    expect(otorgar.status).toBe(200);

    const filas: Array<{ que: string; detalle: string; datos: unknown }> = await dataSource.query(
      `SELECT que, detalle, datos FROM identidad_auditoria WHERE tenant_id = $1 AND que LIKE 'usuario.%' ORDER BY occurred_on`,
      [TENANT_ID_PRUEBA],
    );
    expect(filas.map((f) => f.que)).toEqual(['usuario.clave', 'usuario.permisos']);
    expect(filas[0].detalle).toBe('Le puso una clave nueva a una persona');
    expect(JSON.stringify(filas)).not.toContain('Mostrador.Norte.2026');
  });

  it('la migración marca como dueño al administrador con el correo de la ficha del negocio', async () => {
    await dataSource.query(`UPDATE identidad_usuarios SET email = 'dueno@negocio.cl' WHERE id = $1`, [idDelOtro]);
    await dataSource.query(
      `UPDATE tenancy_configuraciones SET jsonb_negocio = jsonb_set(jsonb_negocio, '{email}', '"Dueno@Negocio.cl"') WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    const migracion = new ElDuenoDelNegocio1785910100000();
    const runner = dataSource.createQueryRunner();
    try {
      await migracion.down(runner);
      await migracion.up(runner);
    } finally {
      await runner.release();
    }
    const duenos: Array<{ id: string }> = await dataSource.query(
      `SELECT id FROM identidad_usuarios WHERE tenant_id = $1 AND es_dueno`,
      [TENANT_ID_PRUEBA],
    );
    expect(duenos.map((d) => d.id)).toEqual([idDelOtro]);
  });

  // Re-auditoría del 19-10: la migración elegía también entre administradores
  // DESACTIVADOS, y podía dejar como dueño protegido a alguien que ya no
  // trabaja ahí (y a nadie al que de verdad maneja el negocio).
  it('la migración no marca como dueño a un administrador desactivado, aunque tenga el correo de la ficha', async () => {
    await dataSource.query(`UPDATE identidad_usuarios SET email = 'dueno@negocio.cl', activo = false WHERE id = $1`, [
      idDelOtro,
    ]);
    await dataSource.query(
      `UPDATE tenancy_configuraciones SET jsonb_negocio = jsonb_set(jsonb_negocio, '{email}', '"dueno@negocio.cl"') WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    const migracion = new ElDuenoDelNegocio1785910100000();
    const runner = dataSource.createQueryRunner();
    try {
      await migracion.down(runner);
      await migracion.up(runner);
    } finally {
      await runner.release();
    }
    const duenos: Array<{ id: string }> = await dataSource.query(
      `SELECT id FROM identidad_usuarios WHERE tenant_id = $1 AND es_dueno`,
      [TENANT_ID_PRUEBA],
    );
    // El único administrador activo que queda es el que maneja el negocio.
    expect(duenos.map((d) => d.id)).toEqual([USUARIO_ID_PRUEBA]);
  });

  it('quien da de alta el negocio nace dueño', async () => {
    const alta = await http.post('/tenants').send({
      nombre: 'Almacén Nuevo',
      subdominio: `almacen${Math.random().toString(36).slice(2, 8)}`,
      rubro: 'generico',
      admin: { username: 'rosa', password: 'Mostrador.Norte.2026' },
      email: 'rosa@almacen.cl',
    });
    expect(alta.status).toBe(201);
    const usuarios: Array<{ username: string; es_dueno: boolean }> = await dataSource.query(
      `SELECT username, es_dueno FROM identidad_usuarios WHERE tenant_id = $1`,
      [(alta.body as { id: string }).id],
    );
    expect(usuarios).toEqual([{ username: 'rosa', es_dueno: true }]);
  });
});
