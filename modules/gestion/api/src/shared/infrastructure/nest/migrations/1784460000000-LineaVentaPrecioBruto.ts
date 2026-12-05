import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Precio bruto por línea (P0 del redondeo): la línea puede guardar el precio
 * FINAL (IVA incluido) además del neto, para que el total cobrado reproduzca
 * exacto el precio de góndola. Nullable: las líneas existentes siguen en modo
 * neto (legacy) sin cambios.
 */
export class LineaVentaPrecioBruto1784460000000 implements MigrationInterface {
  name = 'LineaVentaPrecioBruto1784460000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lineas_venta" ADD "precio_unitario_bruto" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "lineas_venta" DROP COLUMN "precio_unitario_bruto"`);
  }
}
