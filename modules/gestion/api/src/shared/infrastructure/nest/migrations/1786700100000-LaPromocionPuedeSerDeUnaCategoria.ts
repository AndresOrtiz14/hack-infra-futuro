import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA PROMOCIÓN PUEDE SER DE UNA CATEGORÍA ENTERA (catálogo), desde el 24-10-2026.
 *
 * "Cualquier lata, 3 por $3.000": una promo por cantidad que suma productos
 * distintos de la misma categoría. NULL = la promo es de un producto, como
 * todas las que ya existen.
 *
 * Solo agrega una columna que acepta vacío: no puede chocar con datos.
 */
export class LaPromocionPuedeSerDeUnaCategoria1786700100000 implements MigrationInterface {
  name = 'LaPromocionPuedeSerDeUnaCategoria1786700100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_promociones" ADD COLUMN IF NOT EXISTS "categoria" varchar(100)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "catalogo_promociones" DROP COLUMN IF EXISTS "categoria"`);
  }
}
