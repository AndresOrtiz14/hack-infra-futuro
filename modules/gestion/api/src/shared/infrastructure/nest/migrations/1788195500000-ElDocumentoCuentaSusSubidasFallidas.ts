import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CADA DOCUMENTO CUENTA CUÁNTAS VECES EL SII NO LO RECIBIÓ (fiscal), desde el
 * 02-12-2026 (F4.5 y F4.7 del ciclo fiscal).
 *
 * Un sobre que el SII rechazaba al subirlo se reintentaba cada minuto para
 * siempre, sin espera y sin avisarle a nadie. Con este número el envío espera
 * más entre un intento y el siguiente (1, 5, 15 y 60 minutos), parte el sobre
 * para aislar al documento malo y le avisa al administrador.
 *
 * Solo agrega una columna que admite vacío y sin índice: no puede chocar con
 * datos. Los documentos de antes quedan en vacío, que se lee como cero.
 */
export class ElDocumentoCuentaSusSubidasFallidas1788195500000 implements MigrationInterface {
  name = 'ElDocumentoCuentaSusSubidasFallidas1788195500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "documentos_tributarios" ADD COLUMN IF NOT EXISTS "intentos_de_subida" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "documentos_tributarios" DROP COLUMN IF EXISTS "intentos_de_subida"`);
  }
}
