import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Kardex de `Cuenta` (`tesoreria_movimientos_caja`): a diferencia de
 * `CuentaCorrienteCliente` (que ya traía `tesoreria_movimientos_cta_cte`),
 * `Cuenta` solo persistía el saldo actual — sin rastro por movimiento. Esta
 * tabla da la base de idempotencia por `referencia_id` que
 * `AplicarMovimientoCuentaUseCase` necesita para que los handlers de
 * `compra.pagada` / `gasto.registrado` / `gasto.anulado` no dupliquen el
 * egreso si el bus reentrega el mismo evento (mismo mecanismo que
 * `inventario_movimientos.referencia_id`, ver
 * `1784440000000-InventarioReferenciaMovimiento.ts`).
 */
export class TesoreriaMovimientosCaja1784450000000 implements MigrationInterface {
    name = 'TesoreriaMovimientosCaja1784450000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "tesoreria_movimientos_caja" ("id" uuid NOT NULL, "tenant_id" character varying(100) NOT NULL, "cuenta_id" uuid NOT NULL, "delta" integer NOT NULL, "concepto" character varying(200) NOT NULL, "saldo_resultante" integer NOT NULL, "fecha" TIMESTAMP WITH TIME ZONE NOT NULL, "referencia_id" character varying(200), CONSTRAINT "PK_tesoreria_movimientos_caja" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_movimientos_caja_tenant_id" ON "tesoreria_movimientos_caja" ("tenant_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_movimientos_caja_cuenta_id" ON "tesoreria_movimientos_caja" ("cuenta_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_tesoreria_movimientos_caja_tenant_referencia" ON "tesoreria_movimientos_caja" ("tenant_id", "referencia_id") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_movimientos_caja_tenant_referencia"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_movimientos_caja_cuenta_id"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_tesoreria_movimientos_caja_tenant_id"`);
        await queryRunner.query(`DROP TABLE "tesoreria_movimientos_caja"`);
    }

}
