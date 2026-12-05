import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Track G2: batching real de sobres.
 * - `documentos_tributarios` gana `timbrado_en` (desde cuándo corre el plazo
 *   legal de envío; se backfillea con now() para las filas ya timbradas) y
 *   `sobre_id` (en qué sobre viajó al SII), más el índice (tenant, estado)
 *   que sirven los crons.
 * - `sobres_envio` es la unidad de envío/veredicto: un TrackId por sobre,
 *   compartido por sus N DTEs.
 */
export class FiscalSobresEnvio1784324700000 implements MigrationInterface {
    name = 'FiscalSobresEnvio1784324700000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "documentos_tributarios" ADD "timbrado_en" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "documentos_tributarios" ADD "sobre_id" uuid`);
        await queryRunner.query(`UPDATE "documentos_tributarios" SET "timbrado_en" = now() WHERE "estado" = 'timbrado' AND "timbrado_en" IS NULL`);
        await queryRunner.query(`CREATE INDEX "IDX_documentos_tributarios_tenant_estado" ON "documentos_tributarios" ("tenant_id", "estado")`);
        await queryRunner.query(`CREATE TABLE "sobres_envio" (
            "id" uuid NOT NULL,
            "tenant_id" character varying(100) NOT NULL,
            "tipo_sobre" character varying(10) NOT NULL,
            "rut_emisor" character varying(20) NOT NULL,
            "track_id" character varying NOT NULL,
            "estado" character varying(20) NOT NULL,
            "cantidad_documentos" integer NOT NULL,
            "enviado_en" TIMESTAMP WITH TIME ZONE NOT NULL,
            "intentos_consulta" integer NOT NULL DEFAULT '0',
            "proxima_consulta_en" TIMESTAMP WITH TIME ZONE NOT NULL,
            "ultima_consulta_en" TIMESTAMP WITH TIME ZONE,
            "aceptados" integer,
            "rechazados" integer,
            "reparos" integer,
            "glosa" text,
            CONSTRAINT "PK_sobres_envio" PRIMARY KEY ("id")
        )`);
        await queryRunner.query(`CREATE INDEX "IDX_sobres_envio_tenant_estado_proxima" ON "sobres_envio" ("tenant_id", "estado", "proxima_consulta_en")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "IDX_sobres_envio_tenant_estado_proxima"`);
        await queryRunner.query(`DROP TABLE "sobres_envio"`);
        await queryRunner.query(`DROP INDEX "IDX_documentos_tributarios_tenant_estado"`);
        await queryRunner.query(`ALTER TABLE "documentos_tributarios" DROP COLUMN "sobre_id"`);
        await queryRunner.query(`ALTER TABLE "documentos_tributarios" DROP COLUMN "timbrado_en"`);
    }
}
