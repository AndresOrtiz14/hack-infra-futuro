import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL ENCARGO SABE QUE LO ESTÁN ENTREGANDO (ventas), desde el 24-10-2026.
 *
 * Entregar un encargo emite la venta y cobra el saldo, y eso toma unos
 * segundos. Un abono que llegaba en ese rato entraba a la caja y el guardado
 * de la entrega lo pisaba: la caja recibía de más y el encargo decía de menos.
 * `entregando_desde` anota cuándo empezó la entrega que todavía no termina: en
 * ese rato el abono y la anulación esperan. NULL = nadie lo está entregando,
 * que es como quedan todos los encargos de antes.
 *
 * Solo agrega una columna que acepta vacío: no puede chocar con datos.
 */
export class ElEncargoSabeQueLoEstanEntregando1787300100000 implements MigrationInterface {
  name = 'ElEncargoSabeQueLoEstanEntregando1787300100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ventas_encargos" ADD COLUMN IF NOT EXISTS "entregando_desde" timestamptz`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ventas_encargos" DROP COLUMN IF EXISTS "entregando_desde"`);
  }
}
