import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL ENCARGO CUENTA LOS INTENTOS DEL RETIRO (hallazgo H3 de la revisión del
 * hallazgo D, 03-12-2026).
 *
 * La venta del retiro va con la clave `encargo:<id>`. Si un intento dejó un
 * borrador que ya no sirve (era factura y ahora es boleta, o el encargo se
 * corrigió), el retiro lo descarta y sigue con `encargo:<id>:<n>`. Esta
 * columna guarda ese `n`. Nullable, sin valor por defecto y sin índice: las
 * filas que hay quedan en null, que es el primer intento de siempre.
 */
export class ElEncargoCuentaLosIntentosDelRetiro1788300000000 implements MigrationInterface {
  name = 'ElEncargoCuentaLosIntentosDelRetiro1788300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ventas_encargos" ADD COLUMN IF NOT EXISTS "intento_del_retiro" INTEGER NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ventas_encargos" DROP COLUMN IF EXISTS "intento_del_retiro"`);
  }
}
