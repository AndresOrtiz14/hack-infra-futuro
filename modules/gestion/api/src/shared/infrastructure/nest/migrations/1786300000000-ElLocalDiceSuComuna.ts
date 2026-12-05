import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La comuna de cada local.
 *
 * Las boletas y facturas llevaban el código SII del local que vende pero la
 * dirección de la casa matriz. Con la comuna, el documento y el papel llevan
 * la dirección y la comuna del local (`DirOrigen` y `CmnaOrigen`). Nace vacía:
 * mientras el dueño no la completa, el documento sigue con la del negocio,
 * como hasta hoy.
 */
export class ElLocalDiceSuComuna1786300000000 implements MigrationInterface {
  name = 'ElLocalDiceSuComuna1786300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_sucursales" ADD COLUMN IF NOT EXISTS "comuna" varchar(60) NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tenancy_sucursales" DROP COLUMN IF EXISTS "comuna"`);
  }
}
