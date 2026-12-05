import { MigrationInterface, QueryRunner } from "typeorm";

/** Tabla de `NotificacionOrmEntity` (módulo generico/notificaciones). */
export class NotificacionesPersistencia1784100040000 implements MigrationInterface {
    name = 'NotificacionesPersistencia1784100040000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "notificaciones_notificaciones" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "tipo" character varying(30) NOT NULL, "titulo" character varying(255) NOT NULL, "mensaje" text NOT NULL, "datos_contexto" jsonb, "canal" character varying(50), "destinatario_id" uuid, "referencia_id" character varying(150), "leida" boolean NOT NULL DEFAULT false, "occurred_on" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_notificaciones_notificaciones" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_notificaciones_tenant_id" ON "notificaciones_notificaciones" ("tenant_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_notificaciones_tenant_destinatario" ON "notificaciones_notificaciones" ("tenant_id", "destinatario_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_notificaciones_tipo_referencia" ON "notificaciones_notificaciones" ("tipo", "referencia_id") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_notificaciones_tipo_referencia"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_notificaciones_tenant_destinatario"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_notificaciones_tenant_id"`);
        await queryRunner.query(`DROP TABLE "notificaciones_notificaciones"`);
    }

}
