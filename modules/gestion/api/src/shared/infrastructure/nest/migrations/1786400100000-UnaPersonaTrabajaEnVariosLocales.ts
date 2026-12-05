import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * UNA PERSONA EN MÁS DE UN LOCAL (24-10-2026).
 *
 * Hasta acá cada persona tenía un solo local (`sucursal_id`), o todos si era
 * administradora. El dueño decidió que el administrador le pueda asignar
 * varios y que ella elija en cuál trabaja al entrar. `sucursal_id` sigue siendo
 * su local principal (el de siempre, con el que entra); acá van los demás.
 * Todo el que ya existe queda con uno solo, como estaba.
 */
export class UnaPersonaTrabajaEnVariosLocales1786400100000 implements MigrationInterface {
  name = 'UnaPersonaTrabajaEnVariosLocales1786400100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "identidad_usuarios" ADD COLUMN IF NOT EXISTS "otros_locales" uuid[] NOT NULL DEFAULT '{}'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "identidad_usuarios" DROP COLUMN IF EXISTS "otros_locales"`);
  }
}
