import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL ARMADO DEL SOBRE RECLAMA SUS DOCUMENTOS (P6, informe de concurrencia 3.3,
 * prueba 15).
 *
 * `pendientesDeEnvio` era un SELECT pelado por estado='timbrado': el botón
 * "enviar sobres" de administración y el cron de cada minuto —dos caminos al
 * mismo trabajo dentro del MISMO proceso, el guard del cron es un booleano que
 * solo lo protege de sí mismo— leían el mismo lote y los mismos folios
 * viajaban al SII en dos sobres con dos números de seguimiento. El sobre que
 * perdía quedaba huérfano: nadie consultaba jamás su veredicto y el SII veía
 * el documento duplicado.
 *
 * `reclamado_hasta` es la marca del reclamo, con vencimiento: el armador toma
 * el lote con un UPDATE atómico (SELECT interno con FOR UPDATE SKIP LOCKED) y
 * un segundo lector ve la cola vacía. Si el proceso muere con el sobre a
 * medias, la marca vence sola y las filas vuelven — sin limpieza manual.
 * Mismo diseño que el `next_attempt_at` adelantado del outbox (commit
 * 8898841).
 */
export class ElSobreReclamaSusDocumentos1785427000000 implements MigrationInterface {
  name = 'ElSobreReclamaSusDocumentos1785427000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "documentos_tributarios"
        ADD COLUMN IF NOT EXISTS "reclamado_hasta" timestamptz
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "documentos_tributarios"
        DROP COLUMN IF EXISTS "reclamado_hasta"
    `);
  }
}
