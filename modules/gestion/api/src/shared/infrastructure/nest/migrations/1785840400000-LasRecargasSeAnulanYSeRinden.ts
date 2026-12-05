import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LAS RECARGAS SE ANULAN Y SE RINDEN (tesorería), desde el 19-10-2026.
 *
 * - `tesoreria_operaciones_servicio.anulada_en` y `motivo_anulacion`: la
 *   recarga mal anotada se anula (con la clave de un administrador) en vez de
 *   quedar inflando el arqueo y el "a rendir" para siempre.
 * - `tesoreria_servicios_rendiciones`: "le pagué a la compañía". Con esto se
 *   sabe cuánto se le debe a cada una, acumulado, y no solo lo del período.
 *
 * Solo agrega columnas que admiten vacío y una tabla nueva: no aborta con datos
 * reales.
 */
export class LasRecargasSeAnulanYSeRinden1785840400000 implements MigrationInterface {
  name = 'LasRecargasSeAnulanYSeRinden1785840400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_operaciones_servicio" ADD COLUMN "anulada_en" TIMESTAMPTZ`);
    await queryRunner.query(
      `ALTER TABLE "tesoreria_operaciones_servicio" ADD COLUMN "motivo_anulacion" character varying(200)`,
    );
    await queryRunner.query(`
      CREATE TABLE "tesoreria_servicios_rendiciones" (
        "id" uuid PRIMARY KEY,
        "tenant_id" uuid NOT NULL,
        "sucursal_id" uuid NOT NULL,
        "servicio_id" uuid NOT NULL,
        "monto" integer NOT NULL,
        "cuenta_id" uuid NOT NULL,
        "medio_pago" character varying(20) NOT NULL,
        "fecha" TIMESTAMPTZ NOT NULL
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_tesoreria_servicios_rendiciones_local" ON "tesoreria_servicios_rendiciones" ("tenant_id", "sucursal_id", "servicio_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "tesoreria_servicios_rendiciones"`);
    await queryRunner.query(`ALTER TABLE "tesoreria_operaciones_servicio" DROP COLUMN "motivo_anulacion"`);
    await queryRunner.query(`ALTER TABLE "tesoreria_operaciones_servicio" DROP COLUMN "anulada_en"`);
  }
}
