import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LOS DOCUMENTOS QUE LE EMITEN AL COMERCIANTE.
 *
 * Hasta ahora el sistema solo sabía emitir. Esta tabla guarda la otra mitad: la
 * factura que le llega de su proveedor por la casilla de intercambio, que está
 * obligado a contestar y que hoy no quedaba registrada en ninguna parte.
 *
 * EL ÍNDICE ÚNICO ES LA REGLA, no una optimización: el mismo documento llega
 * dos veces con normalidad (un proveedor reenvía el correo, o el proceso se
 * corta entre contestar y marcar el correo como leído). Tipo, folio y emisor
 * identifican un documento sin ambigüedad, y el choque es lo que distingue "ya
 * lo tenía" de "es nuevo" sin una consulta previa que otro proceso pueda
 * adelantar.
 *
 * Ese choque NO sale a la cara del comerciante: el repositorio lo convierte en
 * "no insertó" (`orIgnore`), que es la respuesta correcta y no un error.
 *
 * La tabla nace vacía, así que esta migración no puede abortar contra datos
 * existentes.
 */
export class LaCasillaDeIntercambio1785670000000 implements MigrationInterface {
  name = 'LaCasillaDeIntercambio1785670000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "fiscal_dte_recibidos" (
        "id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "tipo_dte" integer NOT NULL,
        "folio" integer NOT NULL,
        "rut_emisor" character varying(12) NOT NULL,
        "razon_social_emisor" character varying(100),
        "rut_receptor" character varying(12) NOT NULL,
        "monto_total" bigint NOT NULL,
        "fecha_emision" date NOT NULL,
        "envio_id" character varying(100) NOT NULL,
        "nombre_archivo" character varying(150) NOT NULL,
        "xml" text NOT NULL,
        "estado_recepcion" smallint NOT NULL,
        "recibido_en" TIMESTAMP WITH TIME ZONE NOT NULL,
        "respondido_en" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_fiscal_dte_recibidos" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_dte_recibido_por_emisor"
        ON "fiscal_dte_recibidos" ("tenant_id", "tipo_dte", "folio", "rut_emisor")
    `);

    // La bandeja se lee por fecha, del más nuevo al más viejo.
    await queryRunner.query(`
      CREATE INDEX "IDX_dte_recibido_por_fecha"
        ON "fiscal_dte_recibidos" ("tenant_id", "recibido_en" DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_dte_recibido_por_fecha"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_dte_recibido_por_emisor"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "fiscal_dte_recibidos"`);
  }
}
