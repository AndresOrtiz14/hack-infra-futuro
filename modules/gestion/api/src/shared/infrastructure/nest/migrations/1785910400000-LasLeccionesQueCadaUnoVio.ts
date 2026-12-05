import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LAS LECCIONES DE "APRENDE A USARLO" QUE CADA PERSONA YA VIO (19-10-2026):
 * antes solo en el navegador, ahora en el servidor para que sigan a la persona
 * de un equipo a otro. Tabla nueva; no toca nada de lo que ya existe.
 */
export class LasLeccionesQueCadaUnoVio1785910400000 implements MigrationInterface {
  name = 'LasLeccionesQueCadaUnoVio1785910400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "identidad_lecciones_vistas" (
        "usuario_id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "parte" character varying(60) NOT NULL,
        "vista_el" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_identidad_lecciones_vistas" PRIMARY KEY ("usuario_id", "parte")
      )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "identidad_lecciones_vistas"`);
  }
}
