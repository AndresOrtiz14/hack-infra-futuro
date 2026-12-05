import { MigrationInterface, QueryRunner } from "typeorm";

/** Persistencia de tesorería: cajas, cobros + imputaciones, cierres de caja, y cuentas corrientes de clientes + su kardex de movimientos. */
export class TesoreriaPersistencia1784100020000 implements MigrationInterface {
    name = 'TesoreriaPersistencia1784100020000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "tesoreria_cajas" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "nombre" character varying(150) NOT NULL, "tipo" character varying(20) NOT NULL, "saldo_actual" integer NOT NULL, "activa" boolean NOT NULL, CONSTRAINT "PK_tesoreria_cajas" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_cajas_tenant_id" ON "tesoreria_cajas" ("tenant_id") `);

        await queryRunner.query(`CREATE TABLE "tesoreria_cobros" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "cliente_id" uuid NOT NULL, "cuenta_destino_id" uuid NOT NULL, "medio_pago" character varying(20) NOT NULL, "fecha" TIMESTAMP WITH TIME ZONE NOT NULL, "estado" character varying(15) NOT NULL, "fecha_pago" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_tesoreria_cobros" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_cobros_tenant_id" ON "tesoreria_cobros" ("tenant_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_cobros_cliente_id" ON "tesoreria_cobros" ("cliente_id") `);

        await queryRunner.query(`CREATE TABLE "tesoreria_imputaciones_cobro" ("id" uuid NOT NULL, "cobro_id" uuid NOT NULL, "venta_id" uuid NOT NULL, "monto" integer NOT NULL, CONSTRAINT "PK_tesoreria_imputaciones_cobro" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_imputaciones_cobro_cobro_id" ON "tesoreria_imputaciones_cobro" ("cobro_id") `);

        await queryRunner.query(`CREATE TABLE "tesoreria_cierres_caja" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "cuenta_id" uuid NOT NULL, "fecha" TIMESTAMP WITH TIME ZONE NOT NULL, "estado" character varying(15) NOT NULL, "resumen_cobros" integer, "resumen_egresos" integer, "resumen_ventas_del_dia" integer, "resumen_saldo_inicial" integer, "resumen_saldo_final" integer, CONSTRAINT "PK_tesoreria_cierres_caja" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_cierres_caja_tenant_id" ON "tesoreria_cierres_caja" ("tenant_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_cierres_caja_cuenta_id" ON "tesoreria_cierres_caja" ("cuenta_id") `);

        await queryRunner.query(`CREATE TABLE "tesoreria_cuentas_corrientes" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "cliente_id" uuid NOT NULL, "saldo_deudor" integer NOT NULL, CONSTRAINT "PK_tesoreria_cuentas_corrientes" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_cuentas_corrientes_tenant_id" ON "tesoreria_cuentas_corrientes" ("tenant_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_tesoreria_cuentas_corrientes_tenant_cliente" ON "tesoreria_cuentas_corrientes" ("tenant_id", "cliente_id") `);

        await queryRunner.query(`CREATE TABLE "tesoreria_movimientos_cta_cte" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "cuenta_corriente_id" uuid NOT NULL, "tipo" character varying(10) NOT NULL, "monto" integer NOT NULL, "origen" character varying(15) NOT NULL, "referencia_id" character varying(160) NOT NULL, "fecha" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_tesoreria_movimientos_cta_cte" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_movimientos_cta_cte_tenant_id" ON "tesoreria_movimientos_cta_cte" ("tenant_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_movimientos_cta_cte_cuenta_corriente_id" ON "tesoreria_movimientos_cta_cte" ("cuenta_corriente_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_movimientos_cta_cte_referencia_id" ON "tesoreria_movimientos_cta_cte" ("referencia_id") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_movimientos_cta_cte_referencia_id"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_movimientos_cta_cte_cuenta_corriente_id"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_movimientos_cta_cte_tenant_id"`);
        await queryRunner.query(`DROP TABLE "tesoreria_movimientos_cta_cte"`);

        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_cuentas_corrientes_tenant_cliente"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_cuentas_corrientes_tenant_id"`);
        await queryRunner.query(`DROP TABLE "tesoreria_cuentas_corrientes"`);

        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_cierres_caja_cuenta_id"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_cierres_caja_tenant_id"`);
        await queryRunner.query(`DROP TABLE "tesoreria_cierres_caja"`);

        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_imputaciones_cobro_cobro_id"`);
        await queryRunner.query(`DROP TABLE "tesoreria_imputaciones_cobro"`);

        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_cobros_cliente_id"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_cobros_tenant_id"`);
        await queryRunner.query(`DROP TABLE "tesoreria_cobros"`);

        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_cajas_tenant_id"`);
        await queryRunner.query(`DROP TABLE "tesoreria_cajas"`);
    }

}
