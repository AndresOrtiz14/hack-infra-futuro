import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL MOTIVO DEL RECHAZO DEL SII QUEDA GUARDADO (fiscal), desde el 19-10-2026.
 *
 * El cron de veredictos ya recibía la glosa del SII y la mandaba en el evento
 * `dte.rechazado`, pero el documento no la guardaba: la venta quedaba
 * "rechazada" sin que nadie pudiera decirle al comerciante por qué, y sin eso
 * no hay cómo corregirla. Se llena al resolver el veredicto y se limpia al
 * volver a mandar el documento con folio nuevo.
 *
 * Solo agrega una columna que admite vacío: no puede chocar con datos. Los
 * documentos rechazados antes de esto quedan sin motivo (en producción, al
 * 18-10, no había ninguno).
 */
export class ElSiiDiceElMotivo1785920000000 implements MigrationInterface {
  name = 'ElSiiDiceElMotivo1785920000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "documentos_tributarios" ADD COLUMN IF NOT EXISTS "motivo_rechazo" character varying(400)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "documentos_tributarios" DROP COLUMN IF EXISTS "motivo_rechazo"`);
  }
}
