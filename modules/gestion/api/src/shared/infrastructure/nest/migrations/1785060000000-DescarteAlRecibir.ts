import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lo que se tira al abrir el cajón.
 *
 * Va en la LÍNEA de la compra y no en un movimiento aparte porque el descarte
 * pasa en el mismo acto de recibir: es el momento en que el verdulero lo sabe,
 * y anotarlo en otra pantalla más tarde es lo que nadie hace.
 */
export class DescarteAlRecibir1785060000000 implements MigrationInterface {
  name = 'DescarteAlRecibir1785060000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "compras_facturas_lineas"
         ADD COLUMN IF NOT EXISTS "descartado" numeric(10,2) NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_facturas_lineas" DROP COLUMN IF EXISTS "descartado"`);
  }
}
