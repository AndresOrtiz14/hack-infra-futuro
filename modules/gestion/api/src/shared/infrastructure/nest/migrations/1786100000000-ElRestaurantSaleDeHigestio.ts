import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL RESTAURANT SALE DE HIGESTIO (19-10-2026).
 *
 * El restaurant es un sistema aparte desde septiembre, con su propia base. Lo
 * que quedaba acá (mesas, comandas, carta con opciones, cocina, platos
 * perdidos y propina) no lo usaba ningún negocio: en producción solo había
 * datos de prueba (20 mesas y 7 comandas en el negocio de prueba, 12 mesas
 * sembradas en el minimarket, ninguna venta cobrada desde una mesa, ningún
 * negocio con rubro restaurant ni con esos módulos encendidos).
 *
 * LAS RECETAS SE QUEDAN. Las usa la producción de la panadería (al hornear
 * baja la harina) y el producto que se arma con otros. Solo cambian de nombre:
 * `restaurant_recetas` pasa a `recetas` y `restaurant_recetas_insumos` a
 * `recetas_insumos`, sin tocar una fila. Con el nombre de antes queda una
 * vista para el servidor de antes (ver abajo).
 *
 * Además:
 * - el negocio que tuviera rubro `restaurant` pasa a `generico`;
 * - las claves `salon`, `carta`, `cocina` y `propina` salen de los módulos
 *   encendidos del negocio y de los permisos de cada persona. Sin esto, la
 *   persona que tuviera una de esas claves no podría iniciar sesión: el
 *   catálogo ya no las conoce y rechaza la clave desconocida.
 *
 * LO QUE NO SE BORRA EN ESTA SUBIDA (revisión del 24-10-2026). Railway corre
 * las migraciones mientras el servidor de antes sigue atendiendo, y ese
 * servidor lee `comprobantes_venta.comanda_origen_id` en cada venta y las
 * tablas del salón. Borrarlas dejaba las ventas en "Error interno" durante el
 * despliegue. Las nueve tablas del salón, la columna y las dos vistas de las
 * recetas salen en `1787800000000-LoViejoSaleDespuesDeLaOlaCuatro`, que va en el
 * despliegue siguiente.
 *
 * VA DESPUÉS DE TODAS (1786100000000). La primera versión de este cambio
 * llevaba el número 1785840000000, que en la ola 4 quedó ocupado por una
 * migración del salón; esas cuatro migraciones solo del restaurant nunca
 * salieron a producción y se borraron del árbol junto con el salón.
 *
 * EL `down` saca las vistas y les devuelve el nombre a las recetas. Lo que no
 * vuelve son el rubro ni las claves: eran datos de prueba y no hay de dónde
 * sacarlos.
 */
const CLAVES_DEL_SALON = ['salon', 'carta', 'cocina', 'propina'];

export class ElRestaurantSaleDeHigestio1786100000000 implements MigrationInterface {
  name = 'ElRestaurantSaleDeHigestio1786100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // SOLO AGREGAR (revisión del 24-10-2026): Railway corre esto con el
    // servidor de ANTES todavía atendiendo, hasta 300 segundos o más. Ese
    // servidor lee `comanda_origen_id` en cada venta y las tablas del salón,
    // así que esta subida no borra nada: las tablas del salón y la columna se
    // van en `1787800000000-LoViejoSaleDespuesDeLaOlaCuatro`, en el despliegue
    // siguiente, cuando el servidor de antes ya no exista.
    await queryRunner.query(`ALTER TABLE "restaurant_recetas" RENAME TO "recetas"`);
    await queryRunner.query(`ALTER TABLE "restaurant_recetas_insumos" RENAME TO "recetas_insumos"`);
    // El servidor de antes produce y vende productos armados leyendo y
    // escribiendo `restaurant_recetas`: con el mismo nombre queda una vista
    // que es la tabla nueva (una vista simple de Postgres acepta INSERT,
    // UPDATE y DELETE, y toma los valores por defecto de la tabla). Se borra
    // junto con lo demás en el despliegue siguiente.
    await queryRunner.query(`CREATE VIEW "restaurant_recetas" AS SELECT * FROM "recetas"`);
    await queryRunner.query(
      `CREATE VIEW "restaurant_recetas_insumos" AS SELECT * FROM "recetas_insumos"`,
    );

    await queryRunner.query(
      `UPDATE "tenancy_tenants" SET "rubro" = 'generico' WHERE "rubro" = 'restaurant'`,
    );
    await queryRunner.query(
      `UPDATE "tenancy_configuraciones" SET "rubro" = 'generico' WHERE "rubro" = 'restaurant'`,
    );
    // `jsonb - text[]` saca del arreglo cada elemento que sea uno de esos textos.
    // El servidor de antes conoce estas claves y también su ausencia: para él
    // es el salón apagado, que es como lo tenían todos.
    await queryRunner.query(
      `UPDATE "tenancy_configuraciones"
          SET "jsonb_modulos_activos" = "jsonb_modulos_activos" - $1::text[]
        WHERE "jsonb_modulos_activos" ?| $1::text[]`,
      [CLAVES_DEL_SALON],
    );
    await queryRunner.query(
      `UPDATE "identidad_usuarios"
          SET "modulos_permitidos" = "modulos_permitidos" - $1::text[]
        WHERE "modulos_permitidos" ?| $1::text[]`,
      [CLAVES_DEL_SALON],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP VIEW IF EXISTS "restaurant_recetas_insumos"`);
    await queryRunner.query(`DROP VIEW IF EXISTS "restaurant_recetas"`);
    await queryRunner.query(`ALTER TABLE "recetas_insumos" RENAME TO "restaurant_recetas_insumos"`);
    await queryRunner.query(`ALTER TABLE "recetas" RENAME TO "restaurant_recetas"`);
  }
}
