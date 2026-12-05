import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El orden en que se ven las mesas del salón.
 *
 * Sin esto la grilla salía en el orden en que se cargaron, que no es el orden
 * en que están en el local. Un salón con mesa 1, 2 y 3 pegadas a la ventana
 * tiene que verse así en la pantalla: el mozo no traduce, mira y va.
 *
 * Arranca en 0 para todo lo existente y se desempata por nombre, así que el
 * salón de hoy no se desordena al migrar: queda igual hasta que alguien lo
 * acomode a propósito.
 */
export class OrdenDeMesas1784820000000 implements MigrationInterface {
  name = 'OrdenDeMesas1784820000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_mesas" ADD COLUMN IF NOT EXISTS "orden" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "restaurant_mesas" DROP COLUMN IF EXISTS "orden"`);
  }
}
