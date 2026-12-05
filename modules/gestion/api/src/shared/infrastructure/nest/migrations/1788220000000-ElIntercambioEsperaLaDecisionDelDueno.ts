import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA FACTURA QUE LLEGA YA NO SE ACEPTA SOLA (F5.6 del ciclo fiscal, F4 del
 * 12-11). Antes el intercambio firmaba un "ACEPTADO" a toda factura que llegaba
 * por correo. Ahora solo se acusa recibo, y aceptar o reclamar lo decide un
 * administrador. Para contestarle después hace falta a quién (el remitente del
 * correo) y el código con que se acusó el envío, que la respuesta repite.
 *
 * Solo columnas que admiten vacío, sin índices nuevos: no puede chocar con
 * datos existentes. Lo que ya estaba guardado y llegó bien se aceptó solo en
 * su momento, así que se anota así, para que no aparezca como pendiente.
 */
export class ElIntercambioEsperaLaDecisionDelDueno1788220000000 implements MigrationInterface {
  name = 'ElIntercambioEsperaLaDecisionDelDueno1788220000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "fiscal_dte_recibidos"
        ADD COLUMN "correo_remitente" character varying(254),
        ADD COLUMN "codigo_envio" bigint,
        ADD COLUMN "decision_comercial" character varying(10),
        ADD COLUMN "motivo_decision" character varying(256),
        ADD COLUMN "decidido_en" TIMESTAMP WITH TIME ZONE
    `);
    await queryRunner.query(`
      UPDATE "fiscal_dte_recibidos"
         SET "decision_comercial" = 'aceptado',
             "decidido_en" = "recibido_en",
             "motivo_decision" = 'Aceptado automáticamente, antes de que lo decidiera un administrador'
       WHERE "estado_recepcion" = 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "fiscal_dte_recibidos"
        DROP COLUMN IF EXISTS "decidido_en",
        DROP COLUMN IF EXISTS "motivo_decision",
        DROP COLUMN IF EXISTS "decision_comercial",
        DROP COLUMN IF EXISTS "codigo_envio",
        DROP COLUMN IF EXISTS "correo_remitente"
    `);
  }
}
