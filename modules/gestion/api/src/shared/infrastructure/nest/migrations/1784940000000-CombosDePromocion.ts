import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "6 cervezas y el hielo, $12.000".
 *
 * Es la forma de vender de la botillería y no se podía armar con lo que había:
 * las promociones miraban UN producto a la vez, y un combo cruza productos
 * distintos. Sin esto, el cartel de la pared no existía en el sistema y el
 * cajero tenía que tipear la rebaja a mano cada vez.
 */
export class CombosDePromocion1784940000000 implements MigrationInterface {
  name = 'CombosDePromocion1784940000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // El combo no tiene UN producto: los suyos viven en la tabla de al lado.
    await queryRunner.query(
      `ALTER TABLE "catalogo_promociones" ALTER COLUMN "producto_id" DROP NOT NULL`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "catalogo_promocion_items" (
        "id" uuid PRIMARY KEY,
        "promocion_id" uuid NOT NULL,
        "producto_id" uuid NOT NULL,
        "cantidad" integer NOT NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_promocion_items_promocion"
         ON "catalogo_promocion_items" ("promocion_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "catalogo_promocion_items"`);
  }
}
