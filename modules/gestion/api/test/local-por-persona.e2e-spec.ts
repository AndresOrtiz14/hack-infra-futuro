/**
 * EL LOCAL DONDE TRABAJA CADA PERSONA, de punta a punta.
 *
 * Una persona, un local. Lo que se prueba acá es lo que faltaba para que eso
 * fuera cierto y no solo una columna en la base:
 *
 *  - no se le puede asignar un local de otro negocio (ni uno cerrado);
 *  - cambiarle el local corta la sesión que tenía abierta, porque el token
 *    lleva el local y dura ocho horas;
 *  - quien no es administrador y no tiene local no puede mirar "Todos los
 *    locales": trabaja en la casa matriz y la pantalla avisa que falta
 *    asignarle el suyo;
 *  - no se cierra un local con personas asignadas.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

const NORTE = '00000000-0000-4000-8000-0000000000b2';
const DE_OTRO_NEGOCIO = '00000000-0000-4000-8000-0000000000b3';
const OTRO_NEGOCIO = '00000000-0000-4000-8000-000000000002';

/** Lo que contesta el servidor cuando algo choca con una regla. */
interface Rechazo {
  code: string;
  message: string;
}

/** El cuerpo de una respuesta, con la forma que se espera. */
const cuerpo = <T>(r: request.Response): T => r.body as T;

describe('Local por persona — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let base: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    base = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];

  /** Un segundo local abierto en el negocio de pruebas (además de la casa matriz). */
  async function abrirNorte(): Promise<void> {
    await base.query(
      `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, codigo_sii, direccion, es_casa_matriz, activa)
       VALUES ($1, $2, 'Norte', NULL, NULL, false, true)`,
      [NORTE, TENANT_ID_PRUEBA],
    );
  }

  /** Un local que existe, pero en otro negocio. */
  async function localDeOtroNegocio(): Promise<void> {
    await base.query(
      `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, codigo_sii, direccion, es_casa_matriz, activa)
       VALUES ($1, $2, 'Ajeno', NULL, NULL, true, true)`,
      [DE_OTRO_NEGOCIO, OTRO_NEGOCIO],
    );
  }

  async function registrar(body: Record<string, unknown>): Promise<string> {
    const r = await http.post('/usuarios').send({ password: 'pz7vk2qa-mesón', ...body });
    expect(r.status).toBe(201);
    return cuerpo<{ id: string }>(r).id;
  }

  const entrar = (username: string, password = 'pz7vk2qa-mesón') =>
    request(servidor()).post('/auth/login').set('X-Tenant', TENANT_ID_PRUEBA).send({ username, password });

  const conToken = (token: string, r: request.Test, sucursal?: string) => {
    const conCabeceras = r.set('X-Tenant', TENANT_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    return sucursal === undefined ? conCabeceras : conCabeceras.set('X-Sucursal', sucursal);
  };

  it('asignar un local de otro negocio falla y no toca a la persona', async () => {
    await localDeOtroNegocio();
    const id = await registrar({ username: 'maria', modulos: ['ventas'] });

    const r = await http.patch(`/usuarios/${id}`).send({ sucursalId: DE_OTRO_NEGOCIO });

    expect(r.status).toBe(409);
    expect(cuerpo<Rechazo>(r).code).toBe('LOCAL_NO_DISPONIBLE');
    const [fila]: Array<{ sucursal_id: string | null }> = await base.query(
      `SELECT sucursal_id FROM identidad_usuarios WHERE id = $1`,
      [id],
    );
    expect(fila.sucursal_id).toBeNull();
  });

  it('crear a alguien en un local de otro negocio también falla', async () => {
    await localDeOtroNegocio();

    const r = await http.post('/usuarios').send({
      username: 'maria',
      password: 'pz7vk2qa-mesón',
      sucursalId: DE_OTRO_NEGOCIO,
    });

    expect(r.status).toBe(409);
    expect(cuerpo<Rechazo>(r).code).toBe('LOCAL_NO_DISPONIBLE');
  });

  it('cambiar el local corta la sesión vieja, y al volver a entrar queda en el local nuevo', async () => {
    await abrirNorte();
    const id = await registrar({ username: 'maria', modulos: ['ventas'], sucursalId: SUCURSAL_ID_PRUEBA });
    const sesion = await entrar('maria');
    expect(sesion.status).toBe(200);
    const vieja = sesion.body as { accessToken: string; refreshToken: string };
    expect((await conToken(vieja.accessToken, request(servidor()).get('/auth/me'))).status).toBe(200);

    // El token se compara por segundos: el cambio tiene que caer en un segundo
    // posterior al de la firma, como en la vida real.
    await new Promise((listo) => setTimeout(listo, 1100));
    const cambio = await http.patch(`/usuarios/${id}`).send({ sucursalId: NORTE });
    expect(cambio.status).toBe(200);

    const conLaVieja = await conToken(vieja.accessToken, request(servidor()).get('/auth/me'));
    expect(conLaVieja.status).toBe(401);
    expect(cuerpo<Rechazo>(conLaVieja).message).toMatch(/local/);
    // Y la renovación tampoco la estira: es justo la sesión que había que cortar.
    const renovar = await request(servidor()).post('/auth/refresh').send({ refreshToken: vieja.refreshToken });
    expect(renovar.status).toBe(401);

    const nueva = await entrar('maria');
    const activa = await conToken(
      cuerpo<{ accessToken: string }>(nueva).accessToken,
      request(servidor()).get('/sucursales/activa'),
    );
    expect(activa.body).toMatchObject({ alcance: 'una', sucursalId: NORTE, puedeElegir: false });
  });

  it('un cajero sin local en un negocio con dos locales no puede pedir «Todos los locales»', async () => {
    await abrirNorte();
    const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos: ['ventas'] });

    for (const pedido of ['consolidado', NORTE, undefined]) {
      const r = await conToken(token, request(servidor()).get('/sucursales/activa'), pedido);
      expect(r.status).toBe(200);
      // Queda en la casa matriz, fijo, y la pantalla sabe que falta asignarle su local.
      expect(r.body).toMatchObject({
        alcance: 'una',
        sucursalId: SUCURSAL_ID_PRUEBA,
        puedeElegir: false,
        localPorAsignar: true,
      });
      expect(cuerpo<{ disponibles: Array<{ id: string }> }>(r).disponibles.map((s) => s.id)).toEqual([
        SUCURSAL_ID_PRUEBA,
      ]);
    }
  });

  it('con un solo local, al cajero sin local se le asume ese y no falta nada', async () => {
    const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos: ['ventas'] });

    const r = await conToken(token, request(servidor()).get('/sucursales/activa'), 'consolidado');

    expect(r.body).toMatchObject({ alcance: 'una', sucursalId: SUCURSAL_ID_PRUEBA, localPorAsignar: false });
  });

  it('con dos locales, a quien no es admin no se le puede dejar en «Todos los locales»', async () => {
    await abrirNorte();
    const id = await registrar({ username: 'maria', modulos: ['ventas'], sucursalId: NORTE });

    const r = await http.patch(`/usuarios/${id}`).send({ sucursalId: null });

    expect(r.status).toBe(409);
    expect(cuerpo<Rechazo>(r).code).toBe('LOCAL_OBLIGATORIO');
  });

  it('no se cierra un local con personas asignadas', async () => {
    await abrirNorte();
    const id = await registrar({ username: 'maria', nombre: 'María Pérez', modulos: ['ventas'], sucursalId: NORTE });

    const trabado = await http.patch(`/sucursales/${NORTE}/cerrar`);
    expect(trabado.status).toBe(409);
    expect(cuerpo<Rechazo>(trabado).code).toBe('SUCURSAL_CON_PERSONAS_ASIGNADAS');
    expect(cuerpo<Rechazo>(trabado).message).toContain('María Pérez');

    // Cambiándola de local, se cierra.
    expect((await http.patch(`/usuarios/${id}`).send({ sucursalId: SUCURSAL_ID_PRUEBA })).status).toBe(200);
    expect((await http.patch(`/sucursales/${NORTE}/cerrar`)).status).toBe(200);

    // Y a un local cerrado no se puede asignar a nadie.
    const aCerrado = await http.patch(`/usuarios/${id}`).send({ sucursalId: NORTE });
    expect(aCerrado.status).toBe(409);
    expect(cuerpo<Rechazo>(aCerrado).code).toBe('LOCAL_NO_DISPONIBLE');
  });
});
