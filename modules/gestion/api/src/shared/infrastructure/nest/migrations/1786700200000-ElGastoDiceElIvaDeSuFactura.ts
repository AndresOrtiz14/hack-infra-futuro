import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL GASTO DICE EL IVA DE SU FACTURA (compras), desde el 24-10-2026.
 *
 * Con factura, "Lo que quedó" resta el gasto sin su IVA, que se recupera como
 * crédito fiscal (las ventas ya se cuentan sin IVA). NULL = sin factura, que es
 * como quedan todos los gastos de antes: siguen restándose enteros.
 *
 * Solo agrega una columna que acepta vacío: no puede chocar con datos.
 */
export class ElGastoDiceElIvaDeSuFactura1786700200000 implements MigrationInterface {
  name = 'ElGastoDiceElIvaDeSuFactura1786700200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_gastos" ADD COLUMN IF NOT EXISTS "iva_factura" integer`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_gastos" DROP COLUMN IF EXISTS "iva_factura"`);
  }
}
