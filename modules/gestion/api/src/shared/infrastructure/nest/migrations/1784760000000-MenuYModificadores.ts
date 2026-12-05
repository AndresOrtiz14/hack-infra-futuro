import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La carta y las opciones de cada plato.
 *
 * DOS COSAS DISTINTAS, y por eso son tablas distintas:
 *
 * - La **carta** (categorías + ítems) es por LOCAL: dos sucursales de la misma
 *   marca no venden lo mismo, y la de la playa arma su carta de verano sin
 *   tocar la otra. El ítem guarda solo la referencia al producto: el nombre y
 *   el precio viven en el catálogo, y copiarlos acá haría que un cambio de
 *   precio dejara la carta mintiendo.
 *
 * - Los **modificadores** son del PRODUCTO y por lo tanto del negocio entero:
 *   el punto de cocción de un lomo es el mismo en los dos locales, y el "extra
 *   queso" cuesta lo mismo. Colgarlos del local obligaría a cargarlos dos veces
 *   y a que se desincronizaran solos.
 *
 * Lo elegido en una comanda se guarda como FOTO (nombre y precio copiados) en
 * `restaurant_comandas_lineas_modificadores`: si mañana sube el agregado, la
 * mesa que ya lo pidió tiene que seguir mostrando lo que se le cobró.
 */
export class MenuYModificadores1784760000000 implements MigrationInterface {
  name = 'MenuYModificadores1784760000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "restaurant_menu_categorias" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "sucursal_id" uuid NOT NULL,
        "nombre" varchar(60) NOT NULL,
        "orden" integer NOT NULL DEFAULT 0,
        "activa" boolean NOT NULL DEFAULT true
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_restaurant_menu_categorias_local"
         ON "restaurant_menu_categorias" ("tenant_id", "sucursal_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "restaurant_menu_items" (
        "id" uuid PRIMARY KEY,
        "categoria_id" uuid NOT NULL REFERENCES "restaurant_menu_categorias"("id") ON DELETE CASCADE,
        "producto_id" uuid NOT NULL,
        "orden" integer NOT NULL DEFAULT 0
      )
    `);
    // Un plato no se repite dentro de la misma categoría: dos "Lomo a lo pobre"
    // seguidos en Fondos es un error de carga, no una carta con dos lomos.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_restaurant_menu_items"
         ON "restaurant_menu_items" ("categoria_id", "producto_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "restaurant_modificador_grupos" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "producto_id" uuid NOT NULL,
        "nombre" varchar(60) NOT NULL,
        "minimo" integer NOT NULL DEFAULT 0,
        "maximo" integer NOT NULL DEFAULT 1,
        "orden" integer NOT NULL DEFAULT 0
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_restaurant_modificador_grupos_producto"
         ON "restaurant_modificador_grupos" ("tenant_id", "producto_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "restaurant_modificador_opciones" (
        "id" uuid PRIMARY KEY,
        "grupo_id" uuid NOT NULL REFERENCES "restaurant_modificador_grupos"("id") ON DELETE CASCADE,
        "nombre" varchar(60) NOT NULL,
        "precio" integer NOT NULL DEFAULT 0,
        "activa" boolean NOT NULL DEFAULT true,
        "orden" integer NOT NULL DEFAULT 0
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_restaurant_modificador_opciones_grupo"
         ON "restaurant_modificador_opciones" ("grupo_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "restaurant_comandas_lineas_modificadores" (
        "id" uuid PRIMARY KEY,
        "linea_id" uuid NOT NULL REFERENCES "restaurant_comandas_lineas"("id") ON DELETE CASCADE,
        "opcion_id" uuid NOT NULL,
        "nombre" varchar(60) NOT NULL,
        "precio" integer NOT NULL DEFAULT 0
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_restaurant_lineas_modificadores_linea"
         ON "restaurant_comandas_lineas_modificadores" ("linea_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "restaurant_comandas_lineas_modificadores"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "restaurant_modificador_opciones"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "restaurant_modificador_grupos"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "restaurant_menu_items"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "restaurant_menu_categorias"`);
  }
}
