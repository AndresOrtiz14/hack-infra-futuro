import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL COBRO DE LA MÁQUINA SABE DE QUÉ INTENTO ES.
 *
 * Con el cobro integrado, la plata que aprueba la máquina entra sola a la caja
 * (PRD del cobro integrado, M3-RF1). Para que el papel diga "Visa terminada en
 * 4242, autorización A1B2C3" y para que el cierre cruce cada cobro con su
 * intento en vez de adivinar por monto y hora, el cobro guarda de qué intento
 * salió y lo que la máquina contó de la tarjeta.
 *
 * Aditiva: cuatro columnas nullable, sin índice ni backfill. Todo cobro de
 * antes, y todo cobro digitado a mano de acá en adelante, queda en NULL, que es
 * exactamente lo que es: un cobro sin máquina. El código anterior no las lee
 * ni las escribe, así que conviven las dos versiones durante el despliegue.
 */
export class ElCobroDeLaMaquinaSabeDeQueIntentoEs1785620000000 implements MigrationInterface {
  name = 'ElCobroDeLaMaquinaSabeDeQueIntentoEs1785620000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_cobros" ADD COLUMN IF NOT EXISTS "intento_pos_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cobros" ADD COLUMN IF NOT EXISTS "autorizacion" character varying(64)`,
    );
    await queryRunner.query(`ALTER TABLE "tesoreria_cobros" ADD COLUMN IF NOT EXISTS "marca" character varying(30)`);
    await queryRunner.query(`ALTER TABLE "tesoreria_cobros" ADD COLUMN IF NOT EXISTS "ultimos4" character varying(4)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_cobros" DROP COLUMN IF EXISTS "ultimos4"`);
    await queryRunner.query(`ALTER TABLE "tesoreria_cobros" DROP COLUMN IF EXISTS "marca"`);
    await queryRunner.query(`ALTER TABLE "tesoreria_cobros" DROP COLUMN IF EXISTS "autorizacion"`);
    await queryRunner.query(`ALTER TABLE "tesoreria_cobros" DROP COLUMN IF EXISTS "intento_pos_id"`);
  }
}
