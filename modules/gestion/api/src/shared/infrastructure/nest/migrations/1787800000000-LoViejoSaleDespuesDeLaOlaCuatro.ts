import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LO VIEJO SALE, DESPUÉS DE LA OLA 4 (revisión del 24-10-2026).
 *
 * SE MEZCLA EN EL DESPLIEGUE SIGUIENTE AL DE LA OLA 4, cuando el servidor de
 * antes (el de origin/main al 24-10-2026) ya no exista. Railway corre las
 * migraciones con el servidor de antes todavía atendiendo, y ese servidor leía
 * todo lo que esto borra: por eso la ola 4 solo agregó, y esto es la otra
 * mitad. El que atiende mientras corre esto es el servidor de la ola 4, que ya
 * no usa nada de lo que se borra (lo comprueba
 * `subida-con-el-servidor-de-antes.e2e-spec.ts` con las entidades de ese
 * servidor).
 *
 * Saca:
 * - las vistas `restaurant_recetas` y `restaurant_recetas_insumos`, que le
 *   dejaban al servidor de antes producir y vender productos armados después
 *   de que las recetas pasaron a llamarse `recetas` y `recetas_insumos`;
 * - las nueve tablas del salón (y las dos de la ola 4 que solo existen en
 *   bases de desarrollo) y `comprobantes_venta.comanda_origen_id`. En
 *   producción solo tenían datos de prueba (ver
 *   `1786100000000-ElRestaurantSaleDeHigestio`);
 * - las tres columnas del horario del alcohol, que salió del sistema;
 * - las claves de módulo de antes del catálogo nuevo (`caja_completa`,
 *   `notas_debito`, `merma`...), que la ola 4 dejó al lado del módulo junto
 *   para el servidor de antes. El código nuevo ya las traducía al leer, así
 *   que nadie pierde nada: quien tenía una pieza ya tiene el módulo junto.
 *
 * Y repite el relleno del local de las compras y del fiado
 * (`1786400200000-LaCompraYElFiadoSabenDeQueLocalSon`) para lo que el
 * servidor de antes alcanzó a anotar sin local durante el despliegue, en los
 * negocios de un solo local.
 *
 * No aborta con datos reales: DROP ... IF EXISTS y UPDATE sobre listas.
 *
 * EL `down` rehace las tablas del salón VACÍAS, las columnas vacías y las
 * vistas, y devuelve las listas de módulos desde la copia que guarda el `up`.
 */
const TABLAS_DEL_SALON = [
  'restaurant_comandas_lineas_modificadores',
  'restaurant_comandas_lineas',
  'restaurant_platos_perdidos',
  'restaurant_comandas',
  'restaurant_mesas',
  'restaurant_menu_items',
  'restaurant_menu_categorias',
  'restaurant_modificador_opciones',
  'restaurant_modificador_grupos',
  // De la ola 4, que no salió a producción: solo existen en bases de desarrollo.
  'restaurant_cocina_avisos',
  'restaurant_ajustes',
];


/** Las tablas del salón como estaban, en el orden en que se pueden crear. */
const COMO_ERAN = [
  `CREATE TABLE restaurant_comandas (
         id uuid NOT NULL,
         tenant_id uuid NOT NULL,
         sucursal_id uuid NOT NULL,
         mesa_id uuid NOT NULL,
         estado character varying(15) NOT NULL,
         mozo_id uuid,
         abierta_en timestamp with time zone DEFAULT now() NOT NULL,
         cerrada_en timestamp with time zone,
         documento_id uuid,
         propina integer,
         version integer DEFAULT 0 NOT NULL,
         propina_cobrada integer DEFAULT 0 NOT NULL
     )`,
  `CREATE TABLE restaurant_comandas_lineas (
         id uuid NOT NULL,
         comanda_id uuid NOT NULL,
         producto_id uuid,
         descripcion character varying(200) NOT NULL,
         cantidad numeric(14,3) NOT NULL,
         precio_unitario integer NOT NULL,
         nota text,
         estado character varying(12) DEFAULT 'en_cocina'::character varying NOT NULL,
         pedida_en timestamp with time zone DEFAULT now() NOT NULL,
         preparada_en timestamp with time zone,
         venta_id uuid,
         comensal character varying(40)
     )`,
  `CREATE TABLE restaurant_comandas_lineas_modificadores (
         id uuid NOT NULL,
         linea_id uuid NOT NULL,
         opcion_id uuid NOT NULL,
         nombre character varying(60) NOT NULL,
         precio integer DEFAULT 0 NOT NULL
     )`,
  `CREATE TABLE restaurant_menu_categorias (
         id uuid NOT NULL,
         tenant_id uuid NOT NULL,
         sucursal_id uuid NOT NULL,
         nombre character varying(60) NOT NULL,
         orden integer DEFAULT 0 NOT NULL,
         activa boolean DEFAULT true NOT NULL,
         estacion character varying(40)
     )`,
  `CREATE TABLE restaurant_menu_items (
         id uuid NOT NULL,
         categoria_id uuid NOT NULL,
         producto_id uuid NOT NULL,
         orden integer DEFAULT 0 NOT NULL
     )`,
  `CREATE TABLE restaurant_mesas (
         id uuid NOT NULL,
         tenant_id uuid NOT NULL,
         sucursal_id uuid NOT NULL,
         nombre character varying(40) NOT NULL,
         sector character varying(40),
         capacidad integer,
         activa boolean DEFAULT true NOT NULL,
         orden integer DEFAULT 0 NOT NULL
     )`,
  `CREATE TABLE restaurant_modificador_grupos (
         id uuid NOT NULL,
         tenant_id uuid NOT NULL,
         producto_id uuid NOT NULL,
         nombre character varying(60) NOT NULL,
         minimo integer DEFAULT 0 NOT NULL,
         maximo integer DEFAULT 1 NOT NULL,
         orden integer DEFAULT 0 NOT NULL
     )`,
  `CREATE TABLE restaurant_modificador_opciones (
         id uuid NOT NULL,
         grupo_id uuid NOT NULL,
         nombre character varying(60) NOT NULL,
         precio integer DEFAULT 0 NOT NULL,
         activa boolean DEFAULT true NOT NULL,
         orden integer DEFAULT 0 NOT NULL
     )`,
  `CREATE TABLE restaurant_platos_perdidos (
         id uuid NOT NULL,
         tenant_id uuid NOT NULL,
         sucursal_id uuid NOT NULL,
         comanda_id uuid NOT NULL,
         descripcion character varying(200) NOT NULL,
         cantidad numeric(14,3) NOT NULL,
         precio_unitario integer NOT NULL,
         motivo character varying(200) NOT NULL,
         usuario_id uuid,
         perdido_en timestamp with time zone DEFAULT now() NOT NULL
     )`,
  `ALTER TABLE ONLY restaurant_comandas_lineas_modificadores
         ADD CONSTRAINT restaurant_comandas_lineas_modificadores_pkey PRIMARY KEY (id)`,
  `ALTER TABLE ONLY restaurant_comandas_lineas
         ADD CONSTRAINT restaurant_comandas_lineas_pkey PRIMARY KEY (id)`,
  `ALTER TABLE ONLY restaurant_comandas
         ADD CONSTRAINT restaurant_comandas_pkey PRIMARY KEY (id)`,
  `ALTER TABLE ONLY restaurant_menu_categorias
         ADD CONSTRAINT restaurant_menu_categorias_pkey PRIMARY KEY (id)`,
  `ALTER TABLE ONLY restaurant_menu_items
         ADD CONSTRAINT restaurant_menu_items_pkey PRIMARY KEY (id)`,
  `ALTER TABLE ONLY restaurant_mesas
         ADD CONSTRAINT restaurant_mesas_pkey PRIMARY KEY (id)`,
  `ALTER TABLE ONLY restaurant_modificador_grupos
         ADD CONSTRAINT restaurant_modificador_grupos_pkey PRIMARY KEY (id)`,
  `ALTER TABLE ONLY restaurant_modificador_opciones
         ADD CONSTRAINT restaurant_modificador_opciones_pkey PRIMARY KEY (id)`,
  `ALTER TABLE ONLY restaurant_platos_perdidos
         ADD CONSTRAINT restaurant_platos_perdidos_pkey PRIMARY KEY (id)`,
  `CREATE INDEX "IDX_restaurant_lineas_comanda" ON restaurant_comandas_lineas USING btree (comanda_id)`,
  `CREATE INDEX "IDX_restaurant_lineas_estado" ON restaurant_comandas_lineas USING btree (estado)`,
  `CREATE INDEX "IDX_restaurant_lineas_modificadores_linea" ON restaurant_comandas_lineas_modificadores USING btree (linea_id)`,
  `CREATE INDEX "IDX_restaurant_lineas_pendientes" ON restaurant_comandas_lineas USING btree (comanda_id) WHERE (venta_id IS NULL)`,
  `CREATE INDEX "IDX_restaurant_menu_categorias_local" ON restaurant_menu_categorias USING btree (tenant_id, sucursal_id)`,
  `CREATE INDEX "IDX_restaurant_modificador_grupos_producto" ON restaurant_modificador_grupos USING btree (tenant_id, producto_id)`,
  `CREATE INDEX "IDX_restaurant_modificador_opciones_grupo" ON restaurant_modificador_opciones USING btree (grupo_id)`,
  `CREATE INDEX "IDX_restaurant_platos_perdidos_fecha" ON restaurant_platos_perdidos USING btree (tenant_id, sucursal_id, perdido_en)`,
  // Escrito como en su migración original: el texto que muestra pg_dump, puesto
  // tal cual, deja una condición equivalente pero escrita distinto.
  `CREATE UNIQUE INDEX "UQ_restaurant_comanda_abierta" ON restaurant_comandas (mesa_id) WHERE estado IN ('abierta', 'cerrada')`,
  `CREATE UNIQUE INDEX "UQ_restaurant_menu_items" ON restaurant_menu_items USING btree (categoria_id, producto_id)`,
  `CREATE UNIQUE INDEX "UQ_restaurant_mesas_nombre" ON restaurant_mesas USING btree (tenant_id, sucursal_id, nombre)`,
  `CREATE INDEX idx_restaurant_comandas_tenant_estado ON restaurant_comandas USING btree (tenant_id, estado)`,
  `ALTER TABLE ONLY restaurant_comandas_lineas
         ADD CONSTRAINT restaurant_comandas_lineas_comanda_id_fkey FOREIGN KEY (comanda_id) REFERENCES restaurant_comandas(id) ON DELETE CASCADE`,
  `ALTER TABLE ONLY restaurant_comandas_lineas_modificadores
         ADD CONSTRAINT restaurant_comandas_lineas_modificadores_linea_id_fkey FOREIGN KEY (linea_id) REFERENCES restaurant_comandas_lineas(id) ON DELETE CASCADE`,
  `ALTER TABLE ONLY restaurant_comandas
         ADD CONSTRAINT restaurant_comandas_mesa_id_fkey FOREIGN KEY (mesa_id) REFERENCES restaurant_mesas(id)`,
  `ALTER TABLE ONLY restaurant_menu_items
         ADD CONSTRAINT restaurant_menu_items_categoria_id_fkey FOREIGN KEY (categoria_id) REFERENCES restaurant_menu_categorias(id) ON DELETE CASCADE`,
  `ALTER TABLE ONLY restaurant_modificador_opciones
         ADD CONSTRAINT restaurant_modificador_opciones_grupo_id_fkey FOREIGN KEY (grupo_id) REFERENCES restaurant_modificador_grupos(id) ON DELETE CASCADE`,
];


/** Las claves que se juntaron con otra el 24-10-2026, y a cuál. Escritas acá a propósito: una migración describe un momento. */
const SE_JUNTARON: Record<string, string> = {
  notas_debito: 'notas_credito',
  rutas: 'pedidos',
  dashboard_avanzado: 'reportes',
  merma: 'inventario',
  precio_dia: 'inventario',
};

const SALIERON = ['caja_completa', 'fraccionamiento', 'venta_por_pack', 'restriccion_alcohol'];

const VIEJAS = [...Object.keys(SE_JUNTARON), ...SALIERON];

/** Una lista jsonb de claves con las viejas traducidas, sin las que salieron y sin repetir, en su orden. */
function traducirLista(columna: string): string {
  const casos = Object.entries(SE_JUNTARON)
    .map(([vieja, nueva]) => `WHEN '${vieja}' THEN '${nueva}'`)
    .join(' ');
  const salieron = SALIERON.map((c) => `'${c}'`).join(', ');
  return `(
    SELECT COALESCE(jsonb_agg(t.clave ORDER BY t.orden), '[]'::jsonb)
      FROM (
        SELECT CASE e.clave ${casos} ELSE e.clave END AS clave, MIN(e.orden) AS orden
          FROM jsonb_array_elements_text(${columna}) WITH ORDINALITY AS e(clave, orden)
         WHERE e.clave NOT IN (${salieron})
         GROUP BY 1
      ) t
  )`;
}

/** La copia de las listas va en la tabla de respaldo del catálogo nuevo, con su propio nombre. */
const RESPALDO_NEGOCIOS = 'limpieza:tenancy_configuraciones';
const RESPALDO_PERSONAS = 'limpieza:identidad_usuarios';

export class LoViejoSaleDespuesDeLaOlaCuatro1787800000000 implements MigrationInterface {
  name = 'LoViejoSaleDespuesDeLaOlaCuatro1787800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP VIEW IF EXISTS "restaurant_recetas_insumos"`);
    await queryRunner.query(`DROP VIEW IF EXISTS "restaurant_recetas"`);
    for (const tabla of TABLAS_DEL_SALON) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${tabla}" CASCADE`);
    }
    await queryRunner.query(`ALTER TABLE "comprobantes_venta" DROP COLUMN IF EXISTS "comanda_origen_id"`);
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "alcohol_por_dia"`);
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "alcohol_hasta"`);
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "alcohol_desde"`);

    // Las claves viejas salen de las listas, con copia para el down().
    await queryRunner.query(
      `INSERT INTO "respaldo_catalogo_viejo" ("tabla", "fila_id", "datos")
       SELECT $1, c.id::text, jsonb_build_object('lista', c.jsonb_modulos_activos)
         FROM tenancy_configuraciones c
        WHERE jsonb_typeof(c.jsonb_modulos_activos) = 'array' AND c.jsonb_modulos_activos ?| $2::text[]
       ON CONFLICT DO NOTHING`,
      [RESPALDO_NEGOCIOS, VIEJAS],
    );
    await queryRunner.query(
      `INSERT INTO "respaldo_catalogo_viejo" ("tabla", "fila_id", "datos")
       SELECT $1, u.id::text, jsonb_build_object('lista', u.modulos_permitidos)
         FROM identidad_usuarios u
        WHERE jsonb_typeof(u.modulos_permitidos) = 'array' AND u.modulos_permitidos ?| $2::text[]
       ON CONFLICT DO NOTHING`,
      [RESPALDO_PERSONAS, VIEJAS],
    );
    await queryRunner.query(
      `UPDATE tenancy_configuraciones SET jsonb_modulos_activos = ${traducirLista('jsonb_modulos_activos')}
        WHERE jsonb_typeof(jsonb_modulos_activos) = 'array' AND jsonb_modulos_activos ?| $1::text[]`,
      [VIEJAS],
    );
    await queryRunner.query(
      `UPDATE identidad_usuarios SET modulos_permitidos = ${traducirLista('modulos_permitidos')}
        WHERE jsonb_typeof(modulos_permitidos) = 'array' AND modulos_permitidos ?| $1::text[]`,
      [VIEJAS],
    );

    // Lo que el servidor de antes anotó sin local durante el despliegue, en
    // el negocio que tiene (y tuvo) un solo local.
    for (const tabla of ['compras_facturas', 'tesoreria_movimientos_cta_cte']) {
      await queryRunner.query(
        `UPDATE "${tabla}" f
            SET sucursal_id = s.id
           FROM tenancy_sucursales s
          WHERE s.tenant_id = f.tenant_id
            AND f.sucursal_id IS NULL
            AND (SELECT count(*) FROM tenancy_sucursales x WHERE x.tenant_id = f.tenant_id) = 1`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE tenancy_configuraciones c SET jsonb_modulos_activos = r.datos->'lista'
         FROM respaldo_catalogo_viejo r WHERE r.tabla = $1 AND r.fila_id = c.id::text`,
      [RESPALDO_NEGOCIOS],
    );
    await queryRunner.query(
      `UPDATE identidad_usuarios u SET modulos_permitidos = r.datos->'lista'
         FROM respaldo_catalogo_viejo r WHERE r.tabla = $1 AND r.fila_id = u.id::text`,
      [RESPALDO_PERSONAS],
    );
    await queryRunner.query(`DELETE FROM respaldo_catalogo_viejo WHERE tabla IN ($1, $2)`, [
      RESPALDO_NEGOCIOS,
      RESPALDO_PERSONAS,
    ]);

    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "alcohol_desde" varchar(5)`);
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "alcohol_hasta" varchar(5)`);
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "alcohol_por_dia" jsonb`);
    await queryRunner.query(`ALTER TABLE "comprobantes_venta" ADD COLUMN IF NOT EXISTS "comanda_origen_id" uuid`);
    for (const sentencia of COMO_ERAN) {
      await queryRunner.query(sentencia);
    }
    await queryRunner.query(`CREATE VIEW "restaurant_recetas" AS SELECT * FROM "recetas"`);
    await queryRunner.query(`CREATE VIEW "restaurant_recetas_insumos" AS SELECT * FROM "recetas_insumos"`);
  }
}
