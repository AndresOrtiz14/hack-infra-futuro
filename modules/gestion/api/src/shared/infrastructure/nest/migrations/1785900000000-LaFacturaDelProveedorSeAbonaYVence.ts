import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA FACTURA DEL PROVEEDOR SE ABONA Y VENCE (compras), desde el 19-10-2026.
 *
 * - `fecha_vencimiento`: hasta cuándo hay para pagarla. El XML del proveedor la
 *   trae (`FchVenc`) y se leía, pero no se guardaba; ahora se guarda, y se
 *   puede poner a mano. Sin ella no hay "lo que vence esta semana".
 * - `abonos`: los pagos parciales, en orden. Antes la factura solo se podía
 *   pagar entera.
 *
 * Solo agrega columnas: una que admite vacío y otra con valor por defecto
 * (`[]`), así que las facturas que ya existen quedan como estaban (sin
 * vencimiento conocido y sin abonos) y nada puede abortar con datos reales.
 */
export class LaFacturaDelProveedorSeAbonaYVence1785900000000 implements MigrationInterface {
  name = 'LaFacturaDelProveedorSeAbonaYVence1785900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_facturas" ADD COLUMN IF NOT EXISTS "fecha_vencimiento" date`);
    await queryRunner.query(
      `ALTER TABLE "compras_facturas" ADD COLUMN IF NOT EXISTS "abonos" jsonb NOT NULL DEFAULT '[]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_facturas" DROP COLUMN IF EXISTS "abonos"`);
    await queryRunner.query(`ALTER TABLE "compras_facturas" DROP COLUMN IF EXISTS "fecha_vencimiento"`);
  }
}
