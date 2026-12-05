import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LAS FACTURAS QUE LLEGAN POR FOTO.
 *
 * Dos tablas nuevas, vacías, que no tocan nada de lo que existe:
 *
 * - `compras_llaves_de_fotos`: la llave del QR de cada negocio. Una por
 *   negocio, y única entre todos, porque es lo que dice de quién es la foto
 *   que llega sin sesión.
 * - `compras_fotos_factura`: cada foto, con lo que la IA leyó, hasta que
 *   alguien la revise. Las imágenes van en la fila: son pocas por día y
 *   chicas (unos 300 KB en grises).
 */
export class LasFacturasPorFoto1787950000000 implements MigrationInterface {
  name = 'LasFacturasPorFoto1787950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "compras_llaves_de_fotos" (
         "tenant_id" uuid NOT NULL,
         "llave" varchar(64) NOT NULL,
         "creada_en" timestamptz NOT NULL DEFAULT now(),
         CONSTRAINT "PK_compras_llaves_de_fotos" PRIMARY KEY ("tenant_id")
       )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_compras_llaves_de_fotos_llave" ON "compras_llaves_de_fotos" ("llave")`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "compras_fotos_factura" (
         "id" uuid NOT NULL,
         "tenant_id" uuid NOT NULL,
         "estado" varchar(12) NOT NULL,
         "motivo" varchar(30),
         "imagen" bytea NOT NULL,
         "imagen_arriba" bytea,
         "imagen_abajo" bytea,
         "xml" text,
         "rut_emisor" varchar(12),
         "razon_social_emisor" varchar(255),
         "folio" integer,
         "tipo_dte" integer,
         "monto_total" integer,
         "intentos" integer NOT NULL DEFAULT 0,
         "tokens_entrada" integer NOT NULL DEFAULT 0,
         "tokens_salida" integer NOT NULL DEFAULT 0,
         "recibida_en" timestamptz NOT NULL,
         "leida_en" timestamptz,
         "descartada_en" timestamptz,
         CONSTRAINT "PK_compras_fotos_factura" PRIMARY KEY ("id")
       )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_compras_fotos_factura_recibida" ON "compras_fotos_factura" ("tenant_id", "recibida_en")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "compras_fotos_factura"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "compras_llaves_de_fotos"`);
  }
}
