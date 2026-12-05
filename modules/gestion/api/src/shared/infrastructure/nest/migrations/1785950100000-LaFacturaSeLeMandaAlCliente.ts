import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LO QUE SE LE MANDÓ AL CLIENTE DE CADA DOCUMENTO.
 *
 * Una fila por documento tributario: a qué correo salió, cuándo, y si no salió,
 * por qué (sin correo, o el servicio de correo falló). El único por documento
 * es la llave que impide mandar dos veces la misma factura sola: el evento de
 * aceptación llega por dos caminos y el segundo encuentra la fila puesta.
 *
 * Aditiva: tabla nueva y vacía. Las facturas aceptadas antes de esto no se
 * mandan solas; se pueden mandar a mano desde la venta.
 */
export class LaFacturaSeLeMandaAlCliente1785950100000 implements MigrationInterface {
  name = 'LaFacturaSeLeMandaAlCliente1785950100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "fiscal_envios_al_receptor" (
        "id" UUID PRIMARY KEY,
        "tenant_id" UUID NOT NULL,
        "dte_id" UUID NOT NULL,
        "documento_origen_id" UUID NOT NULL,
        "estado" VARCHAR(20) NOT NULL,
        "correo" VARCHAR(255) NULL,
        "intentos" INTEGER NOT NULL DEFAULT 0,
        "motivo" VARCHAR(300) NULL,
        "enviado_en" TIMESTAMPTZ NULL,
        "actualizado_en" TIMESTAMPTZ NOT NULL
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_fiscal_envios_al_receptor_dte" ON "fiscal_envios_al_receptor" ("tenant_id", "dte_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_fiscal_envios_al_receptor_origen" ON "fiscal_envios_al_receptor" ("tenant_id", "documento_origen_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "fiscal_envios_al_receptor"`);
  }
}
