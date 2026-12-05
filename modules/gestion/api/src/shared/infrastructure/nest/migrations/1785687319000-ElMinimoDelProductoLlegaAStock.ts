import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL MÍNIMO QUE SE PUSO EN EL PRODUCTO LLEGA A STOCK.
 *
 * El "avisar cuando queden" vive en dos lados: en la ficha del producto
 * (`catalogo_productos.stock_minimo`, lo que se escribe en Productos o en la
 * columna del Excel) y en la ficha de stock de cada local
 * (`inventario_stocks.stock_minimo`, lo que miran Stock y "Para reponer").
 * Nadie los unía. Medido en producción el 15-09: 825 productos con mínimo y
 * una sola ficha de stock con mínimo.
 *
 * Desde este despliegue el código los une hacia adelante (la ficha nace con el
 * mínimo del producto, y cambiarlo en el producto lo copia a cada local). Esta
 * migración copia los que ya estaban.
 *
 * SOLO TOCA LAS FICHAS EN 0. Una ficha con su propio mínimo es una decisión de
 * ese local y no se pisa.
 *
 * IDEMPOTENTE: después de copiar, esas fichas ya no están en 0, así que una
 * segunda corrida no encuentra nada.
 *
 * REVERSIBLE DE VERDAD: antes de copiar, anota qué fichas cambió y con qué
 * valor estaban (siempre 0) en `inventario_minimos_copiados`. El `down()`
 * devuelve exactamente esas y nada más, y borra la tabla de la anotación. Sin
 * esa tabla, el `down()` tendría que adivinar cuáles copió.
 */
export class ElMinimoDelProductoLlegaAStock1785687319000 implements MigrationInterface {
  name = 'ElMinimoDelProductoLlegaAStock1785687319000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventario_minimos_copiados" (
        "stock_id" uuid NOT NULL,
        "minimo_anterior" numeric(14,3) NOT NULL,
        CONSTRAINT "PK_inventario_minimos_copiados" PRIMARY KEY ("stock_id")
      )
    `);
    await queryRunner.query(`
      INSERT INTO "inventario_minimos_copiados" ("stock_id", "minimo_anterior")
      SELECT s."id", s."stock_minimo"
        FROM "inventario_stocks" s
        JOIN "catalogo_productos" p
          ON p."id" = s."producto_id" AND p."tenant_id"::text = s."tenant_id"::text
       WHERE s."stock_minimo" = 0 AND p."stock_minimo" > 0
      ON CONFLICT ("stock_id") DO NOTHING
    `);
    await queryRunner.query(`
      UPDATE "inventario_stocks" s
         SET "stock_minimo" = p."stock_minimo"
        FROM "catalogo_productos" p
       WHERE p."id" = s."producto_id" AND p."tenant_id"::text = s."tenant_id"::text
         AND s."stock_minimo" = 0 AND p."stock_minimo" > 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "inventario_stocks" s
         SET "stock_minimo" = c."minimo_anterior"
        FROM "inventario_minimos_copiados" c
       WHERE c."stock_id" = s."id"
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS "inventario_minimos_copiados"`);
  }
}
