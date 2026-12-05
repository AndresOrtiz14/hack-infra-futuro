import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Descuento por línea, en pesos BRUTOS (con IVA incluido).
 *
 * Hasta acá no existían los descuentos en ninguna capa del sistema, así que
 * literalmente no había forma de cobrar menos que la suma de los precios de
 * góndola: ni "te lo dejo en $5.000", ni el 10% al vecino, ni la rebaja por
 * producto golpeado.
 *
 * Es bruto y no neto a propósito: se resta del subtotal bruto de la línea y el
 * neto y el IVA se derivan de ahí, así el total sigue siendo EXACTAMENTE lo que
 * paga el cliente (mismo invariante que el precio de góndola por línea).
 *
 * Default 0: las líneas existentes quedan sin descuento, que es lo que eran.
 */
export class LineaVentaDescuento1784500000000 implements MigrationInterface {
    name = 'LineaVentaDescuento1784500000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "lineas_venta" ADD "descuento" integer NOT NULL DEFAULT 0`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "lineas_venta" DROP COLUMN "descuento"`);
    }
}
