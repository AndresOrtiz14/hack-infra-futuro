import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Los cajones y sifones que salen y vuelven en el camión.
 *
 * El envase retornable que ya existía es de mostrador: se cobra y se devuelve
 * ahí mismo. En la distribuidora el envase VIAJA: salen 40 cajones, se dejan 12
 * en un cliente y se traen 8 vacíos del otro. Sin registrarlo, cuántos quedaron
 * en la calle y en poder de quién se lleva en una libreta, y todos los años se
 * pierden unos cuantos.
 */
export class EnvasesQueViajan1785000000000 implements MigrationInterface {
  name = 'EnvasesQueViajan1785000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "despacho_rutas_paradas"
         ADD COLUMN IF NOT EXISTS "envases_dejados" integer NOT NULL DEFAULT 0,
         ADD COLUMN IF NOT EXISTS "envases_recuperados" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "despacho_rutas_paradas"
         DROP COLUMN IF EXISTS "envases_dejados",
         DROP COLUMN IF EXISTS "envases_recuperados"`,
    );
  }
}
