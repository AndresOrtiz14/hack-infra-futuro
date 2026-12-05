/**
 * EL LOCAL QUE ELIGE EL ADMIN TIENE QUE SER UN LOCAL ABIERTO DE SU NEGOCIO, de
 * punta a punta y con dos negocios.
 *
 * El caso real: el dueño cambia de empresa en el mismo navegador y queda
 * guardado el local de la otra. Antes el servidor aceptaba ese `X-Sucursal` tal
 * cual y todas sus pantallas salían filtradas por un local que no es suyo:
 * vacías, sin aviso. Ahora queda en "Todos los locales" y `/sucursales/activa`
 * le dice al front que olvide ese local. Lo mismo con un local ya cerrado.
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
  tokenDeAdminDe,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

const OTRO_NEGOCIO = '00000000-0000-4000-8000-000000000002';
const LOCAL_DEL_OTRO = '00000000-0000-4000-8000-0000000000c1';
const NORTE = '00000000-0000-4000-8000-0000000000c2';

interface LocalActivo {
  alcance: 'una' | 'consolidado';
  sucursalId: string | null;
  localNoValido: boolean;
}

const cuerpo = <T>(r: request.Response): T => r.body as T;

describe('El local elegido que no vale — E2E HTTP', () => {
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
    // El otro negocio, con su propio local.
    await base.query(
      `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, codigo_sii, direccion, es_casa_matriz, activa)
       VALUES ($1, $2, 'Casa matriz del otro', NULL, NULL, true, true)`,
      [LOCAL_DEL_OTRO, OTRO_NEGOCIO],
    );
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];

  /** Dónde queda parado el admin del negocio de pruebas con ese `X-Sucursal`. */
  async function activaCon(sucursal: string): Promise<LocalActivo> {
    const r = await http.get('/sucursales/activa').set('X-Sucursal', sucursal);
    expect(r.status).toBe(200);
    return cuerpo<LocalActivo>(r);
  }

  async function abrirNorte(): Promise<void> {
    await base.query(
      `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, codigo_sii, direccion, es_casa_matriz, activa)
       VALUES ($1, $2, 'Norte', NULL, NULL, false, true)`,
      [NORTE, TENANT_ID_PRUEBA],
    );
  }

  it('con el local de la otra empresa, el admin ve sus datos y no una pantalla vacía', async () => {
    const categoria = await http.post('/categorias-gasto').send({ nombre: 'Combustible' });
    const cuenta = await http.post('/cuentas').send({ nombre: 'Caja principal', tipo: 'caja', saldoInicial: 500000 });
    const gasto = await http.post('/gastos').send({
      categoriaId: cuerpo<{ id: string }>(categoria).id,
      descripcion: 'Combustible camioneta',
      monto: 45000,
      fecha: '2026-10-18T00:00:00.000Z',
      cuentaId: cuerpo<{ id: string }>(cuenta).id,
      medioPago: 'efectivo',
    });
    expect(gasto.status).toBe(201);

    const r = await http.get('/gastos').set('X-Sucursal', LOCAL_DEL_OTRO);

    expect(r.status).toBe(200);
    expect(r.body).toEqual([expect.objectContaining({ descripcion: 'Combustible camioneta' })]);
    expect(await activaCon(LOCAL_DEL_OTRO)).toMatchObject({
      alcance: 'consolidado',
      sucursalId: null,
      localNoValido: true,
    });
  });

  it('el mismo local sí vale para el admin de la otra empresa', async () => {
    const token = await tokenDeAdminDe(app, OTRO_NEGOCIO);
    const r = await request(servidor())
      .get('/sucursales/activa')
      .set('X-Tenant', OTRO_NEGOCIO)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Sucursal', LOCAL_DEL_OTRO);

    expect(r.status).toBe(200);
    expect(cuerpo<LocalActivo>(r)).toMatchObject({ alcance: 'una', sucursalId: LOCAL_DEL_OTRO, localNoValido: false });
  });

  it('su propio local vale, y elegir todos los locales no avisa nada', async () => {
    expect(await activaCon(SUCURSAL_ID_PRUEBA)).toMatchObject({
      alcance: 'una',
      sucursalId: SUCURSAL_ID_PRUEBA,
      localNoValido: false,
    });
    expect(await activaCon('consolidado')).toMatchObject({ alcance: 'consolidado', localNoValido: false });
  });

  it('un local recién abierto vale al instante, y al cerrarlo deja de valer', async () => {
    // Primero se lee la lista sin Norte: el local nuevo tiene que valer igual.
    expect((await activaCon(SUCURSAL_ID_PRUEBA)).alcance).toBe('una');
    await abrirNorte();
    expect(await activaCon(NORTE)).toMatchObject({ alcance: 'una', sucursalId: NORTE });

    const cerrado = await http.patch(`/sucursales/${NORTE}/cerrar`);
    expect(cerrado.status).toBe(200);

    expect(await activaCon(NORTE)).toMatchObject({ alcance: 'consolidado', localNoValido: true });
  });

  it('con un local que no es un id, tampoco se queda filtrando por nada', async () => {
    expect(await activaCon('local-1')).toMatchObject({ alcance: 'consolidado', localNoValido: true });
  });
});
