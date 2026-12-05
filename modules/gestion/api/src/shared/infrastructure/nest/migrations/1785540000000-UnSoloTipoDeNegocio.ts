import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Las 43 tablas donde `tenant_id` todavía era texto. Las otras 16 ya nacieron
 * `uuid` (catálogo, compras, identidad, clientes y parte de tenancy): esta
 * migración termina un cambio que se empezó y quedó a medias, no inventa uno.
 */
const TABLAS = [
  'cafs',
  'certificados_digitales',
  'compras_emparejamientos',
  'comprobantes_venta',
  'despacho_pedidos',
  'despacho_remitos',
  'despacho_rutas',
  'documentos_tributarios',
  'fiscal_emisores',
  'fiscal_folios_anulados',
  'fiscal_rcof_envios',
  'inventario_movimientos',
  'inventario_stocks',
  'inventario_vencimientos',
  'notas_credito',
  'notas_debito',
  'notificaciones_notificaciones',
  'outbox_events',
  'pagos_intentos_pos',
  'pagos_terminales',
  'restaurant_comandas',
  'restaurant_menu_categorias',
  'restaurant_mesas',
  'restaurant_modificador_grupos',
  'restaurant_platos_perdidos',
  'restaurant_recetas',
  'sobres_envio',
  'tenancy_configuraciones',
  'tenancy_sucursales',
  'tesoreria_abonos_tarjeta',
  'tesoreria_cajas',
  'tesoreria_categorias_caja',
  'tesoreria_cierres_caja',
  'tesoreria_cobros',
  'tesoreria_cuentas_corrientes',
  'tesoreria_destino_por_medio',
  'tesoreria_movimientos_caja',
  'tesoreria_movimientos_cta_cte',
  'tesoreria_operaciones_servicio',
  'tesoreria_reservas_fiado',
  'tesoreria_servicios_terceros',
  'tesoreria_vouchers',
  'ventas_encargos',
];

/** El centinela viejo, la cadena que no cabe en un uuid. */
const CENTINELA_VIEJO = '__sin_tenant__';
/** El nuevo: el uuid nulo. Ver `SIN_TENANT` en `tenant-context.ts`. */
const CENTINELA_NUEVO = '00000000-0000-0000-0000-000000000000';

/**
 * UN SOLO TIPO PARA EL IDENTIFICADOR DEL NEGOCIO.
 *
 * `tenant_id` estaba guardado como texto en 43 tablas y como `uuid` en 16. No
 * era desorden al azar: los módulos rehechos hace poco usaban `uuid` y los que
 * no se tocaban desde el principio seguían con texto. Una migración a medio
 * camino.
 *
 * QUÉ COSTABA TENERLO ASÍ. Cada cruce entre un módulo viejo y uno nuevo
 * necesita un cast, y un cast sobre la columna impide usar su índice: la
 * consulta que filtra por negocio —o sea, todas— pierde el índice justo en la
 * tabla grande. Y el centinela era peor: la cadena `'__sin_tenant__'` contra
 * una tabla `uuid` no da "no encontrado", da un ERROR DE FORMATO. El mismo
 * valor fallaba distinto según en qué tabla cayera.
 *
 * POR QUÉ AHORA Y NO DESPUÉS. Cambiar el tipo de una columna reescribe la
 * tabla entera y la bloquea mientras dura. Con las 3.508 filas que hay hoy son
 * segundos; con diez millones es una ventana de mantenimiento con el sistema
 * abajo, avisando a los comerciantes. Es de las pocas deudas cuyo COSTO crece
 * con los datos, no solo su molestia.
 *
 * EL ORDEN IMPORTA Y NO ES NEGOCIABLE: primero se traduce el centinela viejo,
 * después se cambia el tipo. Al revés, el `ALTER` se topa con una cadena que no
 * es un uuid y la migración aborta con la tabla a medio convertir. Es
 * exactamente el error que dejó una instalación nueva sin arrancar el 26-08
 * (leer una columna antes de crearla), visto desde el otro lado.
 */
export class UnSoloTipoDeNegocio1785540000000 implements MigrationInterface {
  name = 'UnSoloTipoDeNegocio1785540000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. El centinela viejo pasa al nuevo, ANTES de tocar ningún tipo.
    //    Son pocas filas y de un bug ya corregido (el cron de trials que
    //    escribía sin abrir el scope del negocio), pero mientras existan
    //    ninguna de esas tablas se puede convertir.
    for (const tabla of TABLAS) {
      await queryRunner.query(`UPDATE "${tabla}" SET "tenant_id" = $1 WHERE "tenant_id" = $2`, [
        CENTINELA_NUEVO,
        CENTINELA_VIEJO,
      ]);
    }

    // 2. Lo que quede y no sea un uuid válido no lo arreglamos por nuestra
    //    cuenta: abortamos y lo decimos. Convertir a ciegas sería inventar un
    //    dueño para filas de alguien.
    for (const tabla of TABLAS) {
      const sueltas = (await queryRunner.query(
        `SELECT "tenant_id", COUNT(*) AS filas FROM "${tabla}"
          WHERE "tenant_id" !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
          GROUP BY "tenant_id"`,
      )) as Array<{ tenant_id: string; filas: string }>;
      if (sueltas.length > 0) {
        const detalle = sueltas.map((f) => `${f.tenant_id} (${f.filas} filas)`).join(', ');
        throw new Error(
          `No puedo convertir "${tabla}".tenant_id a uuid: hay valores que no lo son — ${detalle}. ` +
            'Revisa de dónde salieron antes de seguir; convertirlos a ciegas les inventaría un dueño.',
        );
      }
    }

    // 3. Recién ahora, el cambio de tipo.
    for (const tabla of TABLAS) {
      await queryRunner.query(
        `ALTER TABLE "${tabla}" ALTER COLUMN "tenant_id" TYPE uuid USING "tenant_id"::uuid`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // La vuelta es simple porque todo uuid cabe en un varchar(100). El
    // centinela vuelve a su cadena para que el código viejo lo reconozca.
    for (const tabla of TABLAS) {
      await queryRunner.query(
        `ALTER TABLE "${tabla}" ALTER COLUMN "tenant_id" TYPE character varying(100) USING "tenant_id"::text`,
      );
      await queryRunner.query(`UPDATE "${tabla}" SET "tenant_id" = $1 WHERE "tenant_id" = $2`, [
        CENTINELA_VIEJO,
        CENTINELA_NUEVO,
      ]);
    }
  }
}
