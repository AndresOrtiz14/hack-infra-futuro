import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL DEPÓSITO DE LA MÁQUINA DE TARJETAS DICE DE QUÉ MEDIO ES.
 *
 * La máquina puede depositar el débito y el crédito por separado (el débito al
 * día hábil siguiente, el crédito al otro). El depósito se conciliaba siempre
 * contra débito más crédito del período, así que un depósito solo de débito
 * anotaba como comisión todo el crédito que todavía no llegaba.
 *
 * Aditiva: columna nueva que admite nulo. Los depósitos de antes quedan sin
 * dato y se leen como 'ambos', que es justo como se conciliaron.
 */
export class ElDepositoDeTarjetaDiceSuMedio1785930000000 implements MigrationInterface {
  name = 'ElDepositoDeTarjetaDiceSuMedio1785930000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_abonos_tarjeta" ADD COLUMN IF NOT EXISTS "medio" VARCHAR(10) NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_abonos_tarjeta" DROP COLUMN IF EXISTS "medio"`);
  }
}
