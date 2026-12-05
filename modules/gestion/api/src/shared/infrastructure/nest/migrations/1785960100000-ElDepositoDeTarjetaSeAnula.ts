import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * UN DEPÓSITO DE LA MÁQUINA MAL ANOTADO SE ANULA, NO SE BORRA.
 *
 * Con la clave de un administrador y un motivo: la plata vuelve del banco a
 * "por cobrar", la comisión sale de Gastos y el depósito queda 'anulado'. Estas
 * columnas guardan cuándo, quién y por qué.
 *
 * Aditiva: tres columnas que admiten nulo. El estado ya es texto libre
 * (varchar(15)), así que 'anulado' no pide tocar ninguna restricción.
 */
export class ElDepositoDeTarjetaSeAnula1785960100000 implements MigrationInterface {
  name = 'ElDepositoDeTarjetaSeAnula1785960100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_abonos_tarjeta" ADD COLUMN IF NOT EXISTS "anulado_en" TIMESTAMP WITH TIME ZONE NULL`);
    await queryRunner.query(`ALTER TABLE "tesoreria_abonos_tarjeta" ADD COLUMN IF NOT EXISTS "anulado_por" uuid NULL`);
    await queryRunner.query(`ALTER TABLE "tesoreria_abonos_tarjeta" ADD COLUMN IF NOT EXISTS "motivo_anulacion" VARCHAR(200) NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_abonos_tarjeta" DROP COLUMN IF EXISTS "motivo_anulacion"`);
    await queryRunner.query(`ALTER TABLE "tesoreria_abonos_tarjeta" DROP COLUMN IF EXISTS "anulado_por"`);
    await queryRunner.query(`ALTER TABLE "tesoreria_abonos_tarjeta" DROP COLUMN IF EXISTS "anulado_en"`);
  }
}
