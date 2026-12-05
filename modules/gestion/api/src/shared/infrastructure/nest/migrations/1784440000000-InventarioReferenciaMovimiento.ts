import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Agrega `referencia_id` (nullable) a `inventario_movimientos`: la base de la
 * idempotencia de los handlers de eventos (compra/venta/remito) — antes de
 * aplicar un movimiento originado por un evento se consulta esta columna para
 * no duplicar stock si el bus reentrega el mismo evento (camino rápido +
 * outbox). Null en movimientos manuales (ajuste/entrada/salida vía HTTP).
 */
export class InventarioReferenciaMovimiento1784440000000 implements MigrationInterface {
    name = 'InventarioReferenciaMovimiento1784440000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "inventario_movimientos" ADD "referencia_id" character varying(200)`);
        await queryRunner.query(`CREATE INDEX "IDX_inventario_movimientos_tenant_referencia" ON "inventario_movimientos" ("tenant_id", "referencia_id")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_inventario_movimientos_tenant_referencia"`);
        await queryRunner.query(`ALTER TABLE "inventario_movimientos" DROP COLUMN "referencia_id"`);
    }

}
