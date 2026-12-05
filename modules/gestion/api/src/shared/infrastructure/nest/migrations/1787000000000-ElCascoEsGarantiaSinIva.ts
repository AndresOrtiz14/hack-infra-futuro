import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL CASCO ES UNA GARANTÍA, NO UNA VENTA (24-10-2026).
 *
 * Marca el renglón que cobra la garantía de un envase retornable. Va sin IVA
 * (Art. 28 inc. 3 del Reglamento del DL 825) y la factura lo declara como
 * garantía de envases (`IndExe` 3). Las líneas de antes quedan en `false`:
 * se emitieron como se emitieron y no se tocan.
 *
 * Solo agrega una columna con valor por defecto: no puede chocar con datos.
 */
export class ElCascoEsGarantiaSinIva1787000000000 implements MigrationInterface {
  name = 'ElCascoEsGarantiaSinIva1787000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lineas_venta" ADD COLUMN IF NOT EXISTS "garantia_envase" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "lineas_venta" DROP COLUMN IF EXISTS "garantia_envase"`);
  }
}
