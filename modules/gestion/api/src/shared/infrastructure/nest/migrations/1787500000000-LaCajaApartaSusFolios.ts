import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA CAJA INSTALADA SE APARTA FOLIOS DE BOLETA (fiscal), desde el 30-10-2026.
 *
 * La caja vende sin internet y desde 2026 la boleta impresa puede ir sin
 * timbre (Res. Ex. 207): le bastan números de folio que nadie más vaya a usar.
 * `fiscal_folios_de_la_caja` guarda los que se apartó cada caja, UNA FILA POR
 * FOLIO (el bloque pedido junto comparte `reserva_id`), y en cada uno la
 * venta que salió con él impreso.
 *
 * Una fila por folio para que la base diga sola lo que no puede pasar:
 * - `UQ_folio_de_la_caja_una_vez`: un folio está en un solo bloque (los
 *   bloques no se pisan), por negocio, tipo y ambiente del SII.
 * - `UQ_venta_con_un_folio_de_la_caja`: una venta lleva un solo folio de la
 *   caja. Que un folio quede en una sola venta sale de la forma: la fila tiene
 *   un único `venta_id`, y se llena con un UPDATE que exige que esté vacío.
 *
 * Los dos choques los traduce el repositorio a un error para la persona; no
 * llegan como un 500.
 *
 * Tabla nueva y vacía: no puede chocar con datos.
 */
export class LaCajaApartaSusFolios1787500000000 implements MigrationInterface {
  name = 'LaCajaApartaSusFolios1787500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "fiscal_folios_de_la_caja" (
        "id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "reserva_id" uuid NOT NULL,
        "sucursal_id" uuid NOT NULL,
        "dispositivo_id" uuid NOT NULL,
        "tipo_dte" integer NOT NULL,
        "ambiente" varchar(20) NOT NULL,
        "caf_id" uuid NOT NULL,
        "folio" integer NOT NULL,
        "clave_idempotencia" varchar(100),
        "creada_en" timestamptz NOT NULL,
        "venta_id" uuid,
        "usado_en" timestamptz,
        CONSTRAINT "PK_fiscal_folios_de_la_caja" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_folio_de_la_caja_una_vez"
        ON "fiscal_folios_de_la_caja" ("tenant_id", "tipo_dte", "ambiente", "folio")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_venta_con_un_folio_de_la_caja"
        ON "fiscal_folios_de_la_caja" ("tenant_id", "venta_id")
        WHERE "venta_id" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_folios_de_la_caja_dispositivo"
        ON "fiscal_folios_de_la_caja" ("tenant_id", "dispositivo_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "fiscal_folios_de_la_caja"`);
  }
}
