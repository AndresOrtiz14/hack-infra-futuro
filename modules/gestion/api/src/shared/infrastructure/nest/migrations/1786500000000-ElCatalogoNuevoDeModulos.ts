import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL CATÁLOGO NUEVO DE MÓDULOS Y LOS CUATRO RUBROS (24-10-2026, decisión del
 * dueño). Traduce TODO lo guardado en una sola pasada:
 *
 * - Los módulos encendidos de cada negocio (`jsonb_modulos_activos`) y los
 *   otorgados a cada persona (`modulos_permitidos`). Lo que se juntó pasa al
 *   módulo junto: quien tenía cualquiera de las piezas queda con el módulo
 *   entero (Notas de débito con las de crédito, Rutas con Pedidos, el Tablero
 *   con Reportes, la Merma y el Precio del día con Stock).
 * - La caja completa pasa a ser un ajuste: `caja_con_banco`, encendido en el
 *   negocio que tenía el módulo.
 * - El rubro: genérico y verdulería pasan a almacén, bodega a distribuidora,
 *   en el negocio y en su configuración.
 * - La palabra de la unidad pasa a "Unidad" para todos, salvo la que el
 *   comerciante escribió a mano (se cambian solo las que venían del rubro:
 *   Botella, Bulto, Cajón y Kilo).
 *
 * SOLO AGREGAR (revisión del 24-10-2026). Railway corre esto con el servidor
 * de ANTES todavía atendiendo, y ese servidor lee las columnas del horario del
 * alcohol en cada consulta de la configuración, y entiende las claves viejas
 * (`caja_completa`, `notas_debito`, `merma`...). Por eso acá:
 * - las claves viejas SE QUEDAN en las listas, al lado del módulo junto que se
 *   agrega: el servidor de antes sigue viendo lo mismo, y el código nuevo las
 *   traduce al leer (`traducirClavesModulo`). Todo lo que queda en las listas
 *   es una clave que el servidor de antes conoce;
 * - los cuatro rubros de hoy también los conoce el servidor de antes;
 * - las columnas del horario del alcohol se quedan, y nadie las lee ya.
 * Las claves viejas y las columnas salen en
 * `1787800000000-LoViejoSaleDespuesDeLaOlaCuatro`, en el despliegue siguiente.
 * `es_alcohol` del producto SE QUEDA siempre, porque lo usa el impuesto a las
 * bebidas.
 *
 * Antes de tocar nada guarda una copia de cada fila en
 * `respaldo_catalogo_viejo`, que es lo que usa `down()` para dejarlo todo como
 * estaba. Ninguna consulta de acá puede abortar con datos reales: son UPDATE
 * sobre listas, sin índices únicos nuevos.
 *
 * Las tablas de traducción están escritas acá y no importadas del catálogo a
 * propósito: una migración describe un momento, y si mañana el catálogo cambia
 * otra vez, esta tiene que seguir haciendo lo mismo que hizo hoy.
 */
const SE_JUNTARON: Record<string, string> = {
  notas_debito: 'notas_credito',
  rutas: 'pedidos',
  dashboard_avanzado: 'reportes',
  merma: 'inventario',
  precio_dia: 'inventario',
};

const RUBROS_QUE_SE_JUNTARON: Record<string, string> = {
  generico: 'almacen',
  verduleria: 'almacen',
  bodega: 'distribuidora',
};

const UNIDADES_DEL_RUBRO = ['Botella', 'Bulto', 'Cajón', 'Kilo'];

const CREAR_RESPALDO = `CREATE TABLE IF NOT EXISTS "respaldo_catalogo_viejo" (
         "tabla" varchar(40) NOT NULL,
         "fila_id" text NOT NULL,
         "datos" jsonb NOT NULL,
         CONSTRAINT "PK_respaldo_catalogo_viejo" PRIMARY KEY ("tabla", "fila_id")
       )`;

/**
 * El SQL que le agrega a una lista jsonb de claves el módulo junto de cada
 * pieza que traía, sin repetir y en el orden en que estaban. NO saca ninguna:
 * las viejas se quedan para el servidor de antes (ver arriba).
 */
function traducirLista(columna: string): string {
  const casos = Object.entries(SE_JUNTARON)
    .map(([vieja, nueva]) => `WHEN '${vieja}' THEN '${nueva}'`)
    .join(' ');
  const piezas = Object.keys(SE_JUNTARON)
    .map((c) => `'${c}'`)
    .join(', ');
  return `(
    SELECT COALESCE(jsonb_agg(t.clave ORDER BY t.orden), '[]'::jsonb)
      FROM (
        SELECT u.clave, MIN(u.orden) AS orden
          FROM (
            SELECT e.clave, e.orden
              FROM jsonb_array_elements_text(${columna}) WITH ORDINALITY AS e(clave, orden)
            UNION ALL
            SELECT CASE e.clave ${casos} END, e.orden
              FROM jsonb_array_elements_text(${columna}) WITH ORDINALITY AS e(clave, orden)
             WHERE e.clave IN (${piezas})
          ) u
         GROUP BY u.clave
      ) t
  )`;
}

export class ElCatalogoNuevoDeModulos1786500000000 implements MigrationInterface {
  name = 'ElCatalogoNuevoDeModulos1786500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. La copia de todo lo que se va a tocar, para el down().
    await queryRunner.query(CREAR_RESPALDO);
    await queryRunner.query(
      `INSERT INTO "respaldo_catalogo_viejo" ("tabla", "fila_id", "datos")
       SELECT 'tenancy_configuraciones', c.id::text, to_jsonb(c) FROM tenancy_configuraciones c
       ON CONFLICT DO NOTHING`,
    );
    await queryRunner.query(
      `INSERT INTO "respaldo_catalogo_viejo" ("tabla", "fila_id", "datos")
       SELECT 'tenancy_tenants', t.id::text, jsonb_build_object('rubro', t.rubro) FROM tenancy_tenants t
       ON CONFLICT DO NOTHING`,
    );
    await queryRunner.query(
      `INSERT INTO "respaldo_catalogo_viejo" ("tabla", "fila_id", "datos")
       SELECT 'identidad_usuarios', u.id::text, jsonb_build_object('modulos_permitidos', u.modulos_permitidos)
         FROM identidad_usuarios u
       ON CONFLICT DO NOTHING`,
    );

    // 2. La caja completa pasa a ser un ajuste de la Caja.
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "caja_con_banco" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(
      `UPDATE tenancy_configuraciones SET caja_con_banco = true
        WHERE jsonb_typeof(jsonb_modulos_activos) = 'array' AND jsonb_modulos_activos ? 'caja_completa'`,
    );

    // 3. Los módulos del negocio y los de cada persona.
    await queryRunner.query(
      `UPDATE tenancy_configuraciones
          SET jsonb_modulos_activos = ${traducirLista('jsonb_modulos_activos')}
        WHERE jsonb_typeof(jsonb_modulos_activos) = 'array'`,
    );
    await queryRunner.query(
      `UPDATE identidad_usuarios
          SET modulos_permitidos = ${traducirLista('modulos_permitidos')}
        WHERE jsonb_typeof(modulos_permitidos) = 'array'`,
    );

    // 4. Los rubros, en el negocio y en su configuración.
    for (const [viejo, nuevo] of Object.entries(RUBROS_QUE_SE_JUNTARON)) {
      await queryRunner.query(`UPDATE tenancy_tenants SET rubro = $1 WHERE rubro = $2`, [nuevo, viejo]);
      await queryRunner.query(`UPDATE tenancy_configuraciones SET rubro = $1 WHERE rubro = $2`, [nuevo, viejo]);
    }

    // 5. "Unidad" para todos, sin pisar lo que el comerciante escribió a mano.
    await queryRunner.query(
      `UPDATE tenancy_configuraciones
          SET jsonb_terminologia = jsonb_set(jsonb_terminologia, '{terminoUnidad}', '"Unidad"'::jsonb)
        WHERE jsonb_terminologia->>'terminoUnidad' = ANY($1::text[])`,
      [UNIDADES_DEL_RUBRO],
    );
  }

  /**
   * Vuelve a lo de antes desde la copia: los módulos, el rubro, la palabra de
   * la unidad y el horario del alcohol de cada fila que existía al migrar.
   *
   * LO QUE NO VUELVE EXACTO: lo creado o cambiado DESPUÉS de migrar. Un negocio
   * dado de alta con el catálogo nuevo se queda con sus claves nuevas (que el
   * código de antes no conoce) y con su rubro de los cuatro; uno que cambió su
   * caja a "con banco" después de migrar no recupera el módulo Caja completa.
   * Y si alguien cambió sus módulos después de migrar, ese cambio se pierde:
   * vuelve lo que tenía antes.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    // Sin la copia (alguien la borró a mano) no hay qué devolver, pero el
    // down() no puede caerse por eso: igual devuelve las columnas.
    await queryRunner.query(CREAR_RESPALDO);
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "alcohol_desde" varchar(5)`);
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "alcohol_hasta" varchar(5)`);
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "alcohol_por_dia" jsonb`);

    await queryRunner.query(
      `UPDATE tenancy_configuraciones c
          SET jsonb_modulos_activos = r.datos->'jsonb_modulos_activos',
              rubro = r.datos->>'rubro',
              jsonb_terminologia = r.datos->'jsonb_terminologia',
              alcohol_desde = r.datos->>'alcohol_desde',
              alcohol_hasta = r.datos->>'alcohol_hasta',
              alcohol_por_dia = CASE WHEN jsonb_typeof(r.datos->'alcohol_por_dia') = 'object'
                                     THEN r.datos->'alcohol_por_dia' END
         FROM respaldo_catalogo_viejo r
        WHERE r.tabla = 'tenancy_configuraciones' AND r.fila_id = c.id::text`,
    );
    await queryRunner.query(
      `UPDATE tenancy_tenants t SET rubro = r.datos->>'rubro'
         FROM respaldo_catalogo_viejo r
        WHERE r.tabla = 'tenancy_tenants' AND r.fila_id = t.id::text`,
    );
    await queryRunner.query(
      `UPDATE identidad_usuarios u SET modulos_permitidos = r.datos->'modulos_permitidos'
         FROM respaldo_catalogo_viejo r
        WHERE r.tabla = 'identidad_usuarios' AND r.fila_id = u.id::text`,
    );
    // El negocio creado después de migrar que eligió la caja con banco la
    // recupera como el módulo de antes.
    await queryRunner.query(
      `UPDATE tenancy_configuraciones
          SET jsonb_modulos_activos = jsonb_modulos_activos || '["caja_completa"]'::jsonb
        WHERE caja_con_banco = true
          AND jsonb_typeof(jsonb_modulos_activos) = 'array'
          AND NOT jsonb_modulos_activos ? 'caja_completa'`,
    );
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "caja_con_banco"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "respaldo_catalogo_viejo"`);
  }
}
