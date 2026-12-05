import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA CERTIFICACIÓN DE BOLETA DE CADA NEGOCIO (PRD de la certificación guiada).
 *
 * Una fila por negocio con los pasos que dio ante el SII, los envíos del set y
 * el archivo de folios de prueba, cifrado. Ese archivo NO va a `cafs`, a
 * propósito: `cafs` alimenta la emisión de verdad, y un folio de prueba colado
 * ahí timbraría ventas reales con un número sin valor tributario.
 *
 * Solo agrega: no lee ni cambia ninguna fila existente, así que no puede abortar
 * contra los datos de producción.
 */
export class LaCertificacionGuiada1785630000000 implements MigrationInterface {
  name = 'LaCertificacionGuiada1785630000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "fiscal_certificaciones" (
        "id" uuid PRIMARY KEY,
        "tenant_id" uuid NOT NULL,
        "postulado_el" date,
        "set_pedido_el" timestamptz,
        "usa_sistema_gratuito" boolean,
        "folios_desde" integer,
        "folios_hasta" integer,
        "folios_cargados_el" timestamptz,
        "caf_cifrado" bytea,
        "siguiente_folio" integer,
        "envios" jsonb NOT NULL DEFAULT '[]',
        "reporte" jsonb,
        "revision_pedida_el" timestamptz,
        "aprobado_el" timestamptz,
        "declaracion_el" timestamptz,
        "desafiliado_el" timestamptz,
        "creada_el" timestamptz NOT NULL DEFAULT now(),
        "actualizada_el" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_fiscal_certificaciones_tenant"
        ON "fiscal_certificaciones" ("tenant_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "fiscal_certificaciones"`);
  }
}
