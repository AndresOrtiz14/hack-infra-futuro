import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EN QUÉ LOCALES SE VENDE CADA PRODUCTO (24-10-2026).
 *
 * Hasta acá todo producto se vendía en todos los locales. El dueño decidió que
 * en la ficha se pueda apagar uno en un local: no aparece en el mostrador ni
 * en el conteo de ese local, y su stock ahí se conserva. Por eso es una marca
 * en la ficha de stock de ese local y no se borra nada: se vuelve a prender y
 * el saldo sigue donde estaba. Todo lo que ya existe queda prendido.
 */
export class ElProductoSeApagaEnUnLocal1786400000000 implements MigrationInterface {
  name = 'ElProductoSeApagaEnUnLocal1786400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "inventario_stocks" ADD COLUMN IF NOT EXISTS "se_vende" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "inventario_stocks" DROP COLUMN IF EXISTS "se_vende"`);
  }
}
