import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA BANDEJA DE LAS FACTURAS QUE LLEGAN A LA CASILLA.
 *
 * Una tabla nueva, vacía, que no toca nada de lo que existe. Guarda cada
 * documento que un proveedor manda al correo de facturas del negocio, hasta que
 * alguien lo revisa y lo confirma como compra.
 *
 * El índice único (negocio, emisor, tipo, folio, huella) es el que distingue
 * "ya había llegado" de "es nuevo": el repositorio inserta con ON CONFLICT DO
 * NOTHING, así que un choque nunca llega a la cara del comerciante como error.
 * La huella va en el índice a propósito: dos versiones DISTINTAS del mismo
 * folio quedan las dos, para que una factura falsa que llegó primero no tape a
 * la verdadera.
 */
export class LaBandejaDeFacturas1787700000000 implements MigrationInterface {
  name = 'LaBandejaDeFacturas1787700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "compras_bandeja_facturas" (
         "id" uuid NOT NULL,
         "tenant_id" uuid NOT NULL,
         "tipo_dte" integer NOT NULL,
         "folio" integer NOT NULL,
         "rut_emisor" varchar(12) NOT NULL,
         "razon_social_emisor" varchar(255) NOT NULL,
         "monto_total" integer NOT NULL,
         "fecha_emision" date NOT NULL,
         "remitente" varchar(320) NOT NULL,
         "nombre_archivo" varchar(255) NOT NULL,
         "xml" text NOT NULL,
         "huella" varchar(64) NOT NULL,
         "timbre" varchar(20) NOT NULL,
         "motivo_del_timbre" varchar(255),
         "recibido_en" timestamptz NOT NULL,
         "descartado_en" timestamptz,
         CONSTRAINT "PK_compras_bandeja_facturas" PRIMARY KEY ("id")
       )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_compras_bandeja_documento"
         ON "compras_bandeja_facturas" ("tenant_id", "rut_emisor", "tipo_dte", "folio", "huella")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_compras_bandeja_recibido"
         ON "compras_bandeja_facturas" ("tenant_id", "recibido_en")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "compras_bandeja_facturas"`);
  }
}
