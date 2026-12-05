import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { cerrarApp, crearAppDePruebas, limpiarTablas, sembrarConfiguracionDePruebas } from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { ElCatalogoNuevoDeModulos1786500000000 } from '../src/shared/infrastructure/nest/migrations/1786500000000-ElCatalogoNuevoDeModulos';
import { traducirClavesModulo } from '../src/shared/domain/catalogo-modulos';

/** Las claves que conocía el servidor de origin/main al 24-10-2026 (6b33a22e), el que atendía mientras corría esta migración. */
const CLAVES_MODULO_DEL_SERVIDOR_DE_ANTES: readonly string[] = [
  'dashboard', 'ventas', 'clientes', 'inventario', 'tesoreria', 'caja_completa', 'gastos', 'notas_credito', 'notas_debito', 'remitos', 'cuenta_corriente', 'fiscal', 'dashboard_avanzado', 'reportes', 'libro_iva', 'auditoria', 'merma', 'servicios_terceros', 'promociones', 'vencimientos', 'precio_dia', 'produccion', 'encargos', 'fraccionamiento', 'restriccion_alcohol', 'venta_por_pack', 'envases_retornables', 'pedidos', 'rutas', 'salon', 'carta', 'cocina', 'recetas', 'propina', 'config',
];

/**
 * LA MIGRACIÓN DEL CATÁLOGO NUEVO (24-10-2026): de 30 módulos a los siete
 * grupos, y de siete rubros a cuatro. Lo que importa es que ningún negocio ni
 * ninguna persona pierda algo que hoy usa, y que el down() deje todo como
 * estaba.
 */
describe('la migración del catálogo nuevo', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const migracion = new ElCatalogoNuevoDeModulos1786500000000();
  const PERSONA = '00000000-0000-4000-8000-0000000000d7';

  const MODULOS_DE_ANTES = [
    'dashboard',
    'ventas',
    'clientes',
    'inventario',
    'tesoreria',
    'caja_completa',
    'gastos',
    'notas_credito',
    'notas_debito',
    'cuenta_corriente',
    'dashboard_avanzado',
    'reportes',
    'libro_iva',
    'merma',
    'precio_dia',
    'pedidos',
    'rutas',
    'restriccion_alcohol',
    'venta_por_pack',
    'fraccionamiento',
    'config',
  ];
  const DE_LA_PERSONA = ['ventas', 'notas_debito', 'merma', 'rutas', 'caja_completa'];

  async function correr(paso: 'up' | 'down'): Promise<void> {
    const runner = dataSource.createQueryRunner();
    try {
      await migracion[paso](runner);
    } finally {
      await runner.release();
    }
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
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(dataSource);
    // Se vuelve a la base de antes de la migración y se siembra un negocio
    // como los de producción: una verdulería con la palabra "Cajón", el
    // horario del alcohol, la caja completa y todas las piezas que se juntan.
    await correr('down');
    await dataSource.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado)
       VALUES ($1, 'Verdulería de pruebas', 'catalogo-nuevo', 'verduleria', 'pyme', 'activo')
       ON CONFLICT (id) DO UPDATE SET rubro = 'verduleria'`,
      [TENANT_ID_PRUEBA],
    );
    await dataSource.query(
      `UPDATE tenancy_configuraciones
          SET rubro = 'verduleria',
              jsonb_terminologia = jsonb_set(jsonb_terminologia, '{terminoUnidad}', '"Cajón"'),
              jsonb_modulos_activos = $2::jsonb,
              alcohol_desde = '09:00', alcohol_hasta = '21:00'
        WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA, JSON.stringify(MODULOS_DE_ANTES)],
    );
    await dataSource.query(
      `INSERT INTO identidad_usuarios (id, tenant_id, username, nombre, email, password_hash, es_admin, activo, modulos_permitidos)
       VALUES ($1, $2, 'rosa', 'Rosa', NULL, 'no-se-usa', false, true, $3::jsonb)`,
      [PERSONA, TENANT_ID_PRUEBA, JSON.stringify(DE_LA_PERSONA)],
    );
  });

  afterEach(async () => {
    // La base queda migrada para las suites que vienen después.
    const [{ existe }]: Array<{ existe: boolean }> = await dataSource.query(
      `SELECT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_name = 'tenancy_configuraciones' AND column_name = 'caja_con_banco') AS existe`,
    );
    if (!existe) await correr('up');
  });

  async function configuracion() {
    const [fila] = await dataSource.query(
      `SELECT c.rubro, c.jsonb_terminologia->>'terminoUnidad' AS unidad, c.jsonb_modulos_activos AS modulos,
              to_jsonb(c)->'caja_con_banco' AS caja_con_banco, t.rubro AS rubro_del_negocio
         FROM tenancy_configuraciones c JOIN tenancy_tenants t ON t.id::text = c.tenant_id::text
        WHERE c.tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    return fila as {
      rubro: string;
      unidad: string;
      modulos: string[];
      /** `null` cuando la columna no existe (antes de migrar). */
      caja_con_banco: boolean | null;
      rubro_del_negocio: string;
    };
  }

  async function deLaPersona(): Promise<string[]> {
    const [fila] = await dataSource.query(`SELECT modulos_permitidos FROM identidad_usuarios WHERE id = $1`, [PERSONA]);
    return (fila as { modulos_permitidos: string[] }).modulos_permitidos;
  }

  it('el negocio queda con los módulos juntos, sin perder nada de lo que usaba', async () => {
    await correr('up');

    const despues = await configuracion();
    // Como lo lee el código nuevo (traduce al leer).
    expect(traducirClavesModulo(despues.modulos)).toEqual([
      'dashboard',
      'ventas',
      'clientes',
      'inventario',
      'tesoreria',
      'gastos',
      'notas_credito',
      'cuenta_corriente',
      'reportes',
      'libro_iva',
      'pedidos',
      'config',
    ]);
    // La caja completa pasa a ser el ajuste de la Caja.
    expect(despues.caja_con_banco).toBe(true);
  });

  // Revisión del 24-10-2026: la migración corre con el servidor de antes
  // atendiendo. Las claves viejas se quedan y lo que se agrega lo conoce él.
  it('el servidor de antes sigue viendo lo mismo: no se saca ninguna clave, y todas las conoce', async () => {
    await correr('up');

    const despues = await configuracion();
    expect(despues.modulos).toEqual(expect.arrayContaining(MODULOS_DE_ANTES));
    const persona = await deLaPersona();
    expect(persona).toEqual(expect.arrayContaining(DE_LA_PERSONA));
    const desconocidas = [...despues.modulos, ...persona].filter(
      (clave) => !CLAVES_MODULO_DEL_SERVIDOR_DE_ANTES.includes(clave),
    );
    expect(desconocidas).toEqual([]);
  });

  it('la persona queda con el módulo junto de cada pieza que tenía, y sin lo que salió', async () => {
    await correr('up');

    expect(traducirClavesModulo(await deLaPersona())).toEqual([
      'ventas',
      'notas_credito',
      'inventario',
      'pedidos',
    ]);
  });

  it('el rubro y la palabra de la unidad pasan a los de hoy, en el negocio y en su configuración', async () => {
    await correr('up');

    const despues = await configuracion();
    expect(despues.rubro).toBe('almacen');
    expect(despues.rubro_del_negocio).toBe('almacen');
    expect(despues.unidad).toBe('Unidad');
  });

  it('la palabra que el comerciante escribió a mano no se toca', async () => {
    await dataSource.query(
      `UPDATE tenancy_configuraciones SET jsonb_terminologia = jsonb_set(jsonb_terminologia, '{terminoUnidad}', '"Marraqueta"')
        WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    await correr('up');

    expect((await configuracion()).unidad).toBe('Marraqueta');
  });

  it('deja las columnas del horario del alcohol para el servidor de antes (salen en el despliegue siguiente)', async () => {
    await correr('up');

    const columnas: Array<{ table_name: string; column_name: string }> = await dataSource.query(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE column_name IN ('alcohol_desde', 'alcohol_hasta', 'alcohol_por_dia', 'es_alcohol')
        ORDER BY column_name`,
    );
    expect(columnas.map((c) => c.column_name)).toEqual([
      'alcohol_desde',
      'alcohol_hasta',
      'alcohol_por_dia',
      'es_alcohol',
    ]);
  });

  it('el down() deja todo exactamente como estaba', async () => {
    await correr('up');
    await correr('down');

    const antes = await configuracion();
    expect(antes.modulos).toEqual(MODULOS_DE_ANTES);
    expect(antes.rubro).toBe('verduleria');
    expect(antes.rubro_del_negocio).toBe('verduleria');
    expect(antes.unidad).toBe('Cajón');
    expect(antes.caja_con_banco).toBeNull();
    expect(await deLaPersona()).toEqual(DE_LA_PERSONA);
    const [alcohol] = await dataSource.query(
      `SELECT alcohol_desde, alcohol_hasta FROM tenancy_configuraciones WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    expect(alcohol).toEqual({ alcohol_desde: '09:00', alcohol_hasta: '21:00' });
  });

  it('correrla dos veces no cambia nada la segunda', async () => {
    await correr('up');
    const primera = await configuracion();
    await correr('up');

    expect(await configuracion()).toEqual(primera);
    expect(traducirClavesModulo(await deLaPersona())).toEqual([
      'ventas',
      'notas_credito',
      'inventario',
      'pedidos',
    ]);
  });
});
