import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * QUIÉN ANOTÓ CADA GASTO.
 *
 * El gasto de hoy lo anulaba cualquiera con Gastos, aunque lo hubiera anotado
 * otra persona. Para que lo anule solo quien lo anotó (o un administrador con
 * su clave) el gasto tiene que saber de quién es. Los de antes quedan sin
 * nadie (`NULL`) y se anulan como siempre.
 */
export class ElGastoSabeQuienLoAnoto1785960200000 implements MigrationInterface {
  name = 'ElGastoSabeQuienLoAnoto1785960200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_gastos" ADD COLUMN IF NOT EXISTS "registrado_por" uuid NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_gastos" DROP COLUMN IF EXISTS "registrado_por"`);
  }
}
