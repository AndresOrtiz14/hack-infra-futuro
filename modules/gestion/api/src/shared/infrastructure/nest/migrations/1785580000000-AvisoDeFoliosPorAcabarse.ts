import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LO YA AVISADO SOBRE LOS FOLIOS POR ACABARSE (O5-RF3).
 *
 * El cron avisa cuando a un tipo de documento le quedan folios para 7 días (o
 * 50) y otra vez con 2 días (o 10), una vez por nivel por juego de folios. Para
 * no repetir el aviso cada noche hay que recordar qué se avisó y sobre qué CAF.
 *
 * Tabla nueva y NO una columna en `cafs`, a propósito: `cafs` tiene un solo
 * camino de escritura para su contador de folios (la emisión, bajo lock), y un
 * proceso de fondo que guarde ahí desde una foto vieja puede hacerlo retroceder.
 * Esto no la toca.
 *
 * Solo agrega: no lee ni cambia ninguna fila existente, así que no puede abortar
 * contra los datos de producción.
 */
export class AvisoDeFoliosPorAcabarse1785580000000 implements MigrationInterface {
  name = 'AvisoDeFoliosPorAcabarse1785580000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "fiscal_avisos_de_folios" (
        "id" uuid PRIMARY KEY,
        "tenant_id" uuid NOT NULL,
        "tipo_dte" integer NOT NULL,
        "nivel_avisado" integer,
        "cafs_avisados" jsonb NOT NULL DEFAULT '[]',
        "avisado_en" timestamptz NOT NULL
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_fiscal_avisos_de_folios_tipo"
        ON "fiscal_avisos_de_folios" ("tenant_id", "tipo_dte")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "fiscal_avisos_de_folios"`);
  }
}
