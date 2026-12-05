import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Quién hizo cada venta, cobro y cierre de caja.
 *
 * Hasta acá no quedaba registrado en ningún lado: no se podía saber qué cajero
 * hizo una venta, ni quién cerró la caja el día que no cuadró.
 *
 * Las tres columnas son NULLABLE y sin FK, a propósito:
 * - Los procesos automáticos (crons, handlers del outbox) no corren dentro de
 *   un request y no tienen usuario. Es un caso legítimo, no un error.
 * - Las filas anteriores a esta migración tampoco lo tienen.
 * - Sin FK contra `identidad_usuarios` porque el usuario puede darse de baja y
 *   la venta tiene que seguir existiendo con su rastro.
 */
export class TrazabilidadUsuario1784510000000 implements MigrationInterface {
    name = 'TrazabilidadUsuario1784510000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "comprobantes_venta" ADD "usuario_id" uuid`);
        await queryRunner.query(`ALTER TABLE "tesoreria_cobros" ADD "usuario_id" uuid`);
        await queryRunner.query(`ALTER TABLE "tesoreria_cierres_caja" ADD "usuario_id" uuid`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "tesoreria_cierres_caja" DROP COLUMN "usuario_id"`);
        await queryRunner.query(`ALTER TABLE "tesoreria_cobros" DROP COLUMN "usuario_id"`);
        await queryRunner.query(`ALTER TABLE "comprobantes_venta" DROP COLUMN "usuario_id"`);
    }
}
