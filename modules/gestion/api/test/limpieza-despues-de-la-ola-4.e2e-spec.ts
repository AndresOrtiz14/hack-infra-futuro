import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { cerrarApp, crearAppDePruebas, limpiarTablas, sembrarConfiguracionDePruebas } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { CLAVES_MODULO } from '../src/shared/domain/catalogo-modulos';
import { LoViejoSaleDespuesDeLaOlaCuatro1787800000000 } from '../src/shared/infrastructure/nest/migrations/1787800000000-LoViejoSaleDespuesDeLaOlaCuatro';

/**
 * LO VIEJO SALE, EN EL DESPLIEGUE SIGUIENTE AL DE LA OLA 4.
 *
 * La ola 4 solo agregó, para que el servidor de antes siguiera atendiendo
 * mientras corrían las migraciones. Esto es la otra mitad: se borra lo que ese
 * servidor leía y ya nadie usa, y las listas de módulos quedan solo con las
 * claves de hoy.
 */
describe('lo viejo sale después de la ola 4', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const migracion = new LoViejoSaleDespuesDeLaOlaCuatro1787800000000();
  const PERSONA = '00000000-0000-4000-8000-0000000000e8';

  async function correr(paso: 'up' | 'down'): Promise<void> {
    const runner = dataSource.createQueryRunner();
    try {
      await migracion[paso](runner);
    } finally {
      await runner.release();
    }
  }

  async function existe(nombre: string): Promise<boolean> {
    const [{ hay }]: Array<{ hay: boolean }> = await dataSource.query(
      `SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1) AS hay`,
      [nombre],
    );
    return hay;
  }

  async function columnas(tabla: string, nombres: string[]): Promise<string[]> {
    const filas: Array<{ columna: string }> = await dataSource.query(
      `SELECT column_name AS columna FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1 AND column_name = ANY($2::text[]) ORDER BY 1`,
      [tabla, nombres],
    );
    return filas.map((f) => f.columna);
  }

  beforeAll(async () => {
    const entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  beforeEach(async () => {
    // Como quedó la base después de la ola 4: con lo viejo puesto.
    await correr('down');
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(dataSource);
    await dataSource.query(
      `UPDATE tenancy_configuraciones SET jsonb_modulos_activos = $2::jsonb WHERE tenant_id = $1`,
      [
        TENANT_ID_PRUEBA,
        JSON.stringify(['ventas', 'notas_credito', 'notas_debito', 'inventario', 'merma', 'caja_completa', 'config']),
      ],
    );
    await dataSource.query(
      `INSERT INTO identidad_usuarios (id, tenant_id, username, nombre, email, password_hash, es_admin, activo, modulos_permitidos)
       VALUES ($1, $2, 'rosa', 'Rosa', NULL, 'no-se-usa', false, true, $3::jsonb)`,
      [PERSONA, TENANT_ID_PRUEBA, JSON.stringify(['ventas', 'merma', 'precio_dia', 'rutas', 'pedidos'])],
    );
  });

  afterEach(async () => {
    // La base queda como la deja el despliegue, para las suites que siguen.
    if (await existe('restaurant_mesas')) await correr('up');
  });

  it('borra las tablas del salón, la comanda de la venta, el horario del alcohol y las vistas de las recetas', async () => {
    await correr('up');

    expect(await existe('restaurant_mesas')).toBe(false);
    expect(await existe('restaurant_comandas')).toBe(false);
    expect(await existe('restaurant_recetas')).toBe(false);
    expect(await existe('restaurant_recetas_insumos')).toBe(false);
    expect(await existe('recetas')).toBe(true);
    expect(await columnas('comprobantes_venta', ['comanda_origen_id'])).toEqual([]);
    expect(await columnas('tenancy_configuraciones', ['alcohol_desde', 'alcohol_hasta', 'alcohol_por_dia'])).toEqual([]);
    expect(await columnas('catalogo_productos', ['es_alcohol'])).toEqual(['es_alcohol']);
  });

  it('las listas de módulos quedan solo con las claves de hoy, sin perder nada', async () => {
    await correr('up');

    const [{ m: delNegocio }]: Array<{ m: string[] }> = await dataSource.query(
      `SELECT jsonb_modulos_activos AS m FROM tenancy_configuraciones WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    const [{ m: deLaPersona }]: Array<{ m: string[] }> = await dataSource.query(
      `SELECT modulos_permitidos AS m FROM identidad_usuarios WHERE id = $1`,
      [PERSONA],
    );
    expect(delNegocio).toEqual(['ventas', 'notas_credito', 'inventario', 'config']);
    expect(deLaPersona).toEqual(['ventas', 'inventario', 'pedidos']);
    expect([...delNegocio, ...deLaPersona].filter((c) => !(CLAVES_MODULO as readonly string[]).includes(c))).toEqual(
      [],
    );
  });

  it('lo que el servidor de antes anotó sin local, en un negocio de un solo local, queda en ese local', async () => {
    await dataSource.query(
      `INSERT INTO tesoreria_movimientos_cta_cte (id, tenant_id, cuenta_corriente_id, tipo, monto, origen, referencia_id, fecha, sucursal_id)
       SELECT gen_random_uuid(), $1, gen_random_uuid(), 'cargo', 1000, 'venta', gen_random_uuid(), now(), NULL`,
      [TENANT_ID_PRUEBA],
    );
    await correr('up');

    const [{ sucursal }]: Array<{ sucursal: string | null }> = await dataSource.query(
      `SELECT sucursal_id::text AS sucursal FROM tesoreria_movimientos_cta_cte WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    expect(sucursal).toBe(SUCURSAL_ID_PRUEBA);
  });

  it('el down() devuelve las listas como estaban y rehace lo borrado', async () => {
    await correr('up');
    await correr('down');

    const [{ m }]: Array<{ m: string[] }> = await dataSource.query(
      `SELECT modulos_permitidos AS m FROM identidad_usuarios WHERE id = $1`,
      [PERSONA],
    );
    expect(m).toEqual(['ventas', 'merma', 'precio_dia', 'rutas', 'pedidos']);
    expect(await existe('restaurant_mesas')).toBe(true);
    expect(await existe('restaurant_recetas')).toBe(true);
    expect(await columnas('comprobantes_venta', ['comanda_origen_id'])).toEqual(['comanda_origen_id']);
  });

  it('correrla dos veces no cambia nada la segunda', async () => {
    await correr('up');
    await correr('up');

    const [{ m }]: Array<{ m: string[] }> = await dataSource.query(
      `SELECT modulos_permitidos AS m FROM identidad_usuarios WHERE id = $1`,
      [PERSONA],
    );
    expect(m).toEqual(['ventas', 'inventario', 'pedidos']);
  });
});
