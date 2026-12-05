import { MigrationInterface, QueryRunner } from "typeorm";

export class InventarioPersistencia1784100010000 implements MigrationInterface {
    name = 'InventarioPersistencia1784100010000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "inventario_stocks" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "producto_id" uuid NOT NULL, "saldo_actual" numeric(14,3) NOT NULL, "stock_minimo" numeric(14,3) NOT NULL DEFAULT '0', CONSTRAINT "PK_inventario_stocks_id" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_inventario_stocks_tenant_producto" ON "inventario_stocks" ("tenant_id", "producto_id")`);

        await queryRunner.query(`CREATE TABLE "inventario_movimientos" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "producto_id" uuid NOT NULL, "stock_producto_id" uuid, "tipo" character varying(10) NOT NULL, "cantidad" numeric(14,3) NOT NULL, "motivo" character varying(20) NOT NULL, "cantidad_resultante" numeric(14,3) NOT NULL, "fecha" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_inventario_movimientos_id" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_inventario_movimientos_tenant_id" ON "inventario_movimientos" ("tenant_id")`);
        await queryRunner.query(`CREATE INDEX "IDX_inventario_movimientos_producto_id" ON "inventario_movimientos" ("producto_id")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_inventario_movimientos_producto_id"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_inventario_movimientos_tenant_id"`);
        await queryRunner.query(`DROP TABLE "inventario_movimientos"`);

        await queryRunner.query(`DROP INDEX "public"."IDX_inventario_stocks_tenant_producto"`);
        await queryRunner.query(`DROP TABLE "inventario_stocks"`);
    }

}
