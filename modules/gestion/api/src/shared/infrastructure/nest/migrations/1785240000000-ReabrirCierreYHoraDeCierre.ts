import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * REABRIR UN CIERRE Y LA HORA DE CIERRE DEL LOCAL (C5 del cierre de caja).
 *
 * `reemplazado_por` y `motivo_reapertura` en el cierre: al reabrir, el
 * original NO se edita ni se borra; queda con estado 'reemplazado' apuntando
 * al cierre nuevo que lo reemplaza y con el motivo que dio el supervisor. Sus
 * líneas y su billetaje quedan tal cual, visibles.
 *
 * `hora_de_cierre` en la sucursal (HH:MM, hora chilena, opcional): el
 * recordatorio "la caja sigue abierta" solo suena en los locales que la
 * tienen. Sin ella, no hay recordatorio para ese local. Aditiva.
 */
export class ReabrirCierreYHoraDeCierre1785240000000 implements MigrationInterface {
  name = 'ReabrirCierreYHoraDeCierre1785240000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cierres_caja"
         ADD COLUMN IF NOT EXISTS "reemplazado_por" uuid,
         ADD COLUMN IF NOT EXISTS "motivo_reapertura" varchar(200)`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenancy_sucursales" ADD COLUMN IF NOT EXISTS "hora_de_cierre" varchar(5)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tenancy_sucursales" DROP COLUMN IF EXISTS "hora_de_cierre"`);
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cierres_caja" DROP COLUMN IF EXISTS "motivo_reapertura", DROP COLUMN IF EXISTS "reemplazado_por"`,
    );
  }
}
