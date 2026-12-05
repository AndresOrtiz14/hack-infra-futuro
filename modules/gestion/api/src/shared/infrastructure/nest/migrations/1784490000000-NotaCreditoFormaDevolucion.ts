import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Cómo se le devolvió la plata al cliente en una nota de crédito.
 *
 * Hasta acá la NC solo abonaba la cuenta corriente (le quedaba saldo a favor),
 * así que la devolución en efectivo —el caso normal del mostrador— salía del
 * cajón sin quedar registrada en ningún lado y el arqueo del cierre daba de más
 * todos los días que hubiera habido una.
 *
 * El default `'a_favor'` es deliberado: es exactamente lo que hacían todas las
 * notas anteriores, así que las filas existentes conservan su comportamiento.
 */
export class NotaCreditoFormaDevolucion1784490000000 implements MigrationInterface {
    name = 'NotaCreditoFormaDevolucion1784490000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "notas_credito" ADD "forma_devolucion" character varying(10) NOT NULL DEFAULT 'a_favor'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "notas_credito" DROP COLUMN "forma_devolucion"`);
    }
}
