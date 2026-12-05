import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LOS FOLIOS QUEMADOS SIN USO, con nombre y apellido.
 *
 * Cuando el SII rechaza un documento (o lo acepta con reparos y hay que
 * corregirlo), el reenvío exige folio NUEVO: el anterior queda consumido sin
 * documento válido. Esta tabla es ese registro, y su único cliente es el
 * resumen diario de ventas (RCOF), que debe declararlos en `FoliosAnulados` —
 * el campo que hasta ahora iba vacío porque no había de dónde sacarlo.
 *
 * El único por (tenant, tipo, folio) es la regla de fondo hecha esquema: un
 * folio se quema UNA vez. Si algo intenta anular dos veces el mismo, eso es un
 * bug que conviene que explote acá y no un doble descuento en el reporte.
 */
export class FoliosAnulados1785190000000 implements MigrationInterface {
  name = 'FoliosAnulados1785190000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "fiscal_folios_anulados" (
        "id" uuid PRIMARY KEY,
        "tenant_id" character varying(100) NOT NULL,
        "tipo_dte" integer NOT NULL,
        "folio" integer NOT NULL,
        "dia" date NOT NULL,
        "motivo" character varying(200) NOT NULL,
        "dte_id" uuid,
        "anulado_en" timestamptz NOT NULL,
        CONSTRAINT "UQ_folio_anulado_una_vez" UNIQUE ("tenant_id", "tipo_dte", "folio")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IX_folios_anulados_por_dia"
        ON "fiscal_folios_anulados" ("tenant_id", "dia")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "fiscal_folios_anulados"`);
  }
}
