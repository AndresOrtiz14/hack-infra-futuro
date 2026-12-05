import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL RESUMEN DIARIO SE ANOTA ANTES DE VIAJAR (P4+P5, informe de concurrencia
 * 3.3).
 *
 * La subida al SII es una llamada de red irreversible, y la fila que la
 * representaba recién se guardaba DESPUÉS. Un timeout o una caída en ese
 * hueco — con un solo proceso alcanza — dejaba al SII con un reporte que el
 * sistema no registró en ninguna parte: nadie consultaba su veredicto y la
 * corrida siguiente volvía a mandar el mismo día con la MISMA secuencia, que
 * es exactamente la clase de descuadre que traba una certificación.
 *
 * Ahora la fila nace en estado 'enviando' ANTES de subir, y para eso hacen
 * falta dos cosas del esquema:
 * - `track_id` pasa a nullable: el número de seguimiento recién existe cuando
 *   el SII contesta.
 * - `UQ_rcof_en_vuelo_por_dia` cubre también a 'enviando': la reserva del día
 *   es la que gana la carrera, no el archivo que llega primero al SII.
 */
export class ElRcofSeAnotaAntesDeViajar1785428000000 implements MigrationInterface {
  name = 'ElRcofSeAnotaAntesDeViajar1785428000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "fiscal_rcof_envios" ALTER COLUMN "track_id" DROP NOT NULL`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_rcof_en_vuelo_por_dia"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_rcof_en_vuelo_por_dia"
        ON "fiscal_rcof_envios" ("tenant_id", "dia")
        WHERE "estado" IN ('enviando', 'enviado')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Las reservas sin subida confirmada no existen en el esquema viejo: se
    // dan por perdidas con rastro (no se borran), y el track nulo se rellena
    // con vacío para poder devolver el NOT NULL.
    await queryRunner.query(`
      UPDATE "fiscal_rcof_envios"
         SET "estado" = 'rechazado', "glosa" = COALESCE("glosa", 'reserva sin subida confirmada (rollback de 1785428000000)')
       WHERE "estado" = 'enviando'
    `);
    await queryRunner.query(`UPDATE "fiscal_rcof_envios" SET "track_id" = '' WHERE "track_id" IS NULL`);
    await queryRunner.query(`ALTER TABLE "fiscal_rcof_envios" ALTER COLUMN "track_id" SET NOT NULL`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_rcof_en_vuelo_por_dia"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_rcof_en_vuelo_por_dia"
        ON "fiscal_rcof_envios" ("tenant_id", "dia")
        WHERE "estado" = 'enviado'
    `);
  }
}
