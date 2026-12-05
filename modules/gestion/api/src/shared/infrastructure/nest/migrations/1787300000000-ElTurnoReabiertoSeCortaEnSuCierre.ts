import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL TURNO REABIERTO SE CORTA EN SU CIERRE (tesorería), desde el 24-10-2026.
 *
 * Se reabría la caja A del lunes cuando la B del mismo local ya había cerrado
 * el martes, y el arqueo de A (que cuenta las ventas y la tarjeta por local y
 * por hora) esperaba también lo del martes. `corte_del_local` guarda la hora en
 * que se cerró el turno original: las ventas y los cobros del local cuentan
 * hasta ahí. NULL = sin corte, que es como quedan todos los turnos de antes y
 * los que nunca se reabrieron.
 *
 * Solo agrega una columna que acepta vacío: no puede chocar con datos.
 */
export class ElTurnoReabiertoSeCortaEnSuCierre1787300000000 implements MigrationInterface {
  name = 'ElTurnoReabiertoSeCortaEnSuCierre1787300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_cierres_caja" ADD COLUMN IF NOT EXISTS "corte_del_local" timestamptz`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_cierres_caja" DROP COLUMN IF EXISTS "corte_del_local"`);
  }
}
