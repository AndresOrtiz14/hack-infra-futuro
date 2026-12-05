import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El candado que impide que dos mozos se pisen en la misma mesa.
 *
 * La comanda se reescribe entera cada vez que se guarda. Sin este número, el
 * segundo en guardar borraba lo que el primero acababa de hacer: el postre que
 * se agregó desde la tablet desaparecía de la cuenta aunque ya hubiera salido
 * de la cocina, y nadie se enteraba hasta que el cliente reclamaba.
 */
export class VersionDeLaComanda1784870000000 implements MigrationInterface {
  name = 'VersionDeLaComanda1784870000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas" ADD COLUMN IF NOT EXISTS "version" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "restaurant_comandas" DROP COLUMN IF EXISTS "version"`);
  }
}
