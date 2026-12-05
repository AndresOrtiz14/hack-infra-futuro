import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * En qué unidad está escrita cada línea de la receta.
 *
 * El cocinero piensa en gramos ("300 g de carne") y el stock está en kilos,
 * porque así se compra. Hasta ahora había que escribir 0,3 a mano: una coma
 * corrida de lugar descuenta diez veces más carne de la que se usó, y nada
 * avisa.
 *
 * `null` es "la misma unidad del insumo", que es como se comportan todas las
 * recetas que ya existen: la migración no las cambia.
 */
export class UnidadEnLaReceta1784850000000 implements MigrationInterface {
  name = 'UnidadEnLaReceta1784850000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_recetas_insumos"
         ADD COLUMN IF NOT EXISTS "unidad" varchar(20)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_recetas_insumos" DROP COLUMN IF EXISTS "unidad"`,
    );
  }
}
