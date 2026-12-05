import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La palta por kilo Y de a una.
 *
 * Tres columnas en el producto en vez de una tabla aparte: son dos formas de
 * vender lo mismo, no una lista abierta. El stock se sigue llevando en la
 * unidad base y no cambia nada.
 */
export class UnidadAlternativa1785050000000 implements MigrationInterface {
  name = 'UnidadAlternativa1785050000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos"
         ADD COLUMN IF NOT EXISTS "unidad_alternativa" varchar(30),
         ADD COLUMN IF NOT EXISTS "precio_unidad_alternativa" integer,
         ADD COLUMN IF NOT EXISTS "equivalencia_unidad_alternativa" numeric(12,4)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos"
         DROP COLUMN IF EXISTS "unidad_alternativa",
         DROP COLUMN IF EXISTS "precio_unidad_alternativa",
         DROP COLUMN IF EXISTS "equivalencia_unidad_alternativa"`,
    );
  }
}
