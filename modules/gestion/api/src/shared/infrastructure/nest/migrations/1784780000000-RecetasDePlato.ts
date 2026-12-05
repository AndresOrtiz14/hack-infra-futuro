import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La receta de un plato: qué insumos consume y cuánto de cada uno.
 *
 * UN NIVEL, a propósito. Un plato lleva insumos; un insumo no lleva otra
 * receta. Las sub-recetas (la salsa que es preparación y a la vez insumo de
 * tres platos) son la parte más pesada del modelo y van después: hacerlas ahora
 * complicaría el caso que resuelve el 90% de las cocinas para servir a uno que
 * todavía no existe.
 *
 * Un plato tiene UNA receta: dos recetas del mismo plato serían dos verdades
 * sobre qué se descuenta, y el índice único lo impide en la base.
 *
 * La cantidad es `numeric` y no entero: media palta, 0,15 kg de carne. Redondear
 * a unidades enteras haría que el stock mintiera desde el primer plato.
 */
export class RecetasDePlato1784780000000 implements MigrationInterface {
  name = 'RecetasDePlato1784780000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "restaurant_recetas" (
        "id" uuid PRIMARY KEY,
        "tenant_id" varchar(100) NOT NULL,
        "plato_id" uuid NOT NULL
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_restaurant_recetas_plato"
         ON "restaurant_recetas" ("tenant_id", "plato_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "restaurant_recetas_insumos" (
        "id" uuid PRIMARY KEY,
        "receta_id" uuid NOT NULL REFERENCES "restaurant_recetas"("id") ON DELETE CASCADE,
        "insumo_id" uuid NOT NULL,
        "cantidad" numeric(14,3) NOT NULL
      )
    `);
    // Un insumo no se repite dentro de la misma receta: "papas 0,2 kg" dos veces
    // es un error de carga, no una receta que lleva papas dos veces.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_restaurant_recetas_insumos"
         ON "restaurant_recetas_insumos" ("receta_id", "insumo_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "restaurant_recetas_insumos"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "restaurant_recetas"`);
  }
}
