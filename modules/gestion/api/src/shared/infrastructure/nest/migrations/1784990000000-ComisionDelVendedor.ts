import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La comisión del vendedor, sobre lo que COBRA.
 *
 * La distribuidora le paga comisión al vendedor y al repartidor, y se paga
 * sobre lo cobrado, no sobre lo vendido: lo que quedó fiado todavía no es plata
 * de nadie, y pagar por eso es pagar dos veces si el cliente después no paga.
 */
export class ComisionDelVendedor1784990000000 implements MigrationInterface {
  name = 'ComisionDelVendedor1784990000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "identidad_usuarios" ADD COLUMN IF NOT EXISTS "comision_porcentaje" numeric(5,2)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "identidad_usuarios" DROP COLUMN IF EXISTS "comision_porcentaje"`,
    );
  }
}
