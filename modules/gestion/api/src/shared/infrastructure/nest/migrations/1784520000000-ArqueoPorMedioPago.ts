import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Medio de pago en el kardex de caja, para que el arqueo pueda separar lo que
 * está EN EL CAJÓN de lo que entró por tarjeta o transferencia.
 *
 * El problema que resuelve: el cierre sumaba todo junto y le pedía al cajero
 * que contara esa cifra, pero el cajero solo puede contar billetes. Con
 * cualquier venta con débito, el arqueo daba "faltante" por definición.
 *
 * Nullable y sin default: `null` significa "sin medio declarado" (apertura de
 * caja, ajuste manual, y todos los movimientos anteriores a esta columna). El
 * arqueo los cuenta como "otros", nunca como efectivo — asumir que lo viejo
 * fue efectivo habría inventado plata en el cajón.
 */
export class ArqueoPorMedioPago1784520000000 implements MigrationInterface {
    name = 'ArqueoPorMedioPago1784520000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "tesoreria_movimientos_caja" ADD "medio_pago" character varying(20)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "tesoreria_movimientos_caja" DROP COLUMN "medio_pago"`);
    }
}
