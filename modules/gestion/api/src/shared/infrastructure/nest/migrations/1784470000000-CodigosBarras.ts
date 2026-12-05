import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Diccionario GLOBAL de códigos de barras (sin tenant_id a propósito):
 * ean → nombre/marca. Base comunitaria + cache de Open Food Facts.
 */
export class CodigosBarras1784470000000 implements MigrationInterface {
  name = 'CodigosBarras1784470000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "codigos_barras" (
        "ean" character varying(14) NOT NULL,
        "nombre" text NOT NULL,
        "marca" text,
        "fuente" character varying(16) NOT NULL,
        "veces_usado" integer NOT NULL DEFAULT 0,
        "actualizado_en" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_codigos_barras" PRIMARY KEY ("ean")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "codigos_barras"`);
  }
}
