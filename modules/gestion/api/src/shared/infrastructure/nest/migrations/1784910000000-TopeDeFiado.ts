import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hasta cuánto se le fía a cada cliente.
 *
 * "Ya te debe mucho" es la conversación que el almacenero tiene todas las
 * semanas y que el sistema no ayudaba a tener: la deuda se veía, pero nada
 * frenaba, así que el número crecía hasta que era tarde para cobrarlo.
 *
 * Arranca en `null` para todos: nadie se despierta con un tope que no puso.
 */
export class TopeDeFiado1784910000000 implements MigrationInterface {
  name = 'TopeDeFiado1784910000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "clientes_clientes" ADD COLUMN IF NOT EXISTS "tope_fiado" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "clientes_clientes" DROP COLUMN IF EXISTS "tope_fiado"`);
  }
}
