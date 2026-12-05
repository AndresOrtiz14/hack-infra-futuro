import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * REENVIARLE AL CLIENTE SU FACTURA TIENE TOPE POR DÍA (F16 del 12-11, hallazgo
 * F5.12 del ciclo fiscal).
 *
 * El botón "Mandar al cliente" no tenía tope: cada clic era un correo. La fila
 * del envío cuenta los reenvíos a mano del día chileno; el día nuevo arranca la
 * cuenta de cero. Dos columnas que se agregan con valor por defecto: no tocan
 * las filas que hay ni agregan índices.
 */
export class ReenviarAlClienteTieneTope1788210000000 implements MigrationInterface {
  name = 'ReenviarAlClienteTieneTope1788210000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "fiscal_envios_al_receptor" ADD COLUMN IF NOT EXISTS "reenvios_del_dia" INTEGER NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "fiscal_envios_al_receptor" ADD COLUMN IF NOT EXISTS "dia_de_los_reenvios" DATE NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "fiscal_envios_al_receptor" DROP COLUMN IF EXISTS "dia_de_los_reenvios"`);
    await queryRunner.query(`ALTER TABLE "fiscal_envios_al_receptor" DROP COLUMN IF EXISTS "reenvios_del_dia"`);
  }
}
