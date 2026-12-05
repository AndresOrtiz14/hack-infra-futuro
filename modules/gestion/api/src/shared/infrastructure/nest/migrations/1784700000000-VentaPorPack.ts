import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El producto puede venderse suelto o por pack, sin duplicarlo en el catálogo.
 *
 * La botillería vende la lata suelta y el pack de seis más barato. Hasta acá la
 * única forma era crear dos productos, y entonces el stock quedaba partido en
 * dos fichas para la misma mercadería física: se vendían seis latas del pack y
 * el stock de "lata suelta" no se movía.
 *
 * Las dos columnas van juntas o no van: un pack sin precio, o un precio sin
 * cantidad, no se puede vender.
 */
export class VentaPorPack1784700000000 implements MigrationInterface {
  name = 'VentaPorPack1784700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "unidades_por_pack" numeric(12,3)`,
    );
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "precio_pack" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "precio_pack"`);
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "unidades_por_pack"`,
    );
  }
}
