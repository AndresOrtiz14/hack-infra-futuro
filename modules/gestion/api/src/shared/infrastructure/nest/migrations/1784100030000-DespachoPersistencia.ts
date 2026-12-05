import { MigrationInterface, QueryRunner } from "typeorm";

export class DespachoPersistencia1784100030000 implements MigrationInterface {
    name = 'DespachoPersistencia1784100030000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "despacho_remitos" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "cliente_id" uuid NOT NULL, "fecha" TIMESTAMP WITH TIME ZONE NOT NULL, "estado" character varying(15) NOT NULL, "numero" integer, "venta_id" uuid, CONSTRAINT "PK_despacho_remitos" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_despacho_remitos_tenant_id" ON "despacho_remitos"  ("tenant_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_despacho_remitos_tenant_numero" ON "despacho_remitos"  ("tenant_id", "numero") `);
        await queryRunner.query(`CREATE TABLE "despacho_remitos_lineas" ("id" uuid NOT NULL, "remito_id" uuid NOT NULL, "producto_id" uuid, "descripcion" text NOT NULL, "cantidad" numeric(14,3) NOT NULL, "precio_unitario" integer, CONSTRAINT "PK_despacho_remitos_lineas" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_despacho_remitos_lineas_remito_id" ON "despacho_remitos_lineas"  ("remito_id") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_despacho_remitos_lineas_remito_id"`);
        await queryRunner.query(`DROP TABLE "despacho_remitos_lineas"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_despacho_remitos_tenant_numero"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_despacho_remitos_tenant_id"`);
        await queryRunner.query(`DROP TABLE "despacho_remitos"`);
    }

}
