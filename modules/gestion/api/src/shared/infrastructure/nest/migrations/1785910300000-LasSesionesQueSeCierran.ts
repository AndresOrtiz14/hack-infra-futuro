import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LAS SESIONES QUE SE CIERRAN CON "SALIR" (19-10-2026): la renovación de una
 * sesión cerrada ya no sirve. Una fila por persona y sesión (el momento en que
 * entró, en segundos). Tabla nueva; no toca nada de lo que ya existe.
 */
export class LasSesionesQueSeCierran1785910300000 implements MigrationInterface {
  name = 'LasSesionesQueSeCierran1785910300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "identidad_sesiones_cerradas" (
        "usuario_id" uuid NOT NULL,
        "inicio" bigint NOT NULL,
        "cerrada_el" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_identidad_sesiones_cerradas" PRIMARY KEY ("usuario_id", "inicio")
      )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "identidad_sesiones_cerradas"`);
  }
}
