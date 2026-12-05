import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA RESERVA DE CUPO SABE DE QUÉ VENTA ES.
 *
 * `tesoreria_reservas_fiado` guardaba (cuenta, monto, vencimiento) y nada más,
 * así que el cargo de una venta consumía "la reserva más vieja de ese monto".
 * En una botillería los montos repetidos son la norma, y eso abre dos agujeros:
 *
 * 1. El cargo que llega TARDE (la reserva de su venta ya venció y la purgó otra
 *    verificación) borra la reserva VIVA de otra venta del mismo monto. Esa
 *    otra venta queda sin respaldo, una tercera pasa el tope, y vuelve la doble
 *    aprobación que la reserva vino a cerrar.
 * 2. El reintento de un comprobante YA emitido volvía a reservar: la primera
 *    reserva ya la consumió el cargo, así que la segunda queda huérfana
 *    estrangulando el cupo del cliente, o —si la deuda quedó justa— hace
 *    rebotar con "tope superado" un reintento que solo pedía el número que ya
 *    salió impreso.
 *
 * Con `comprobante_id`, cada reserva es de SU venta: el cargo borra la suya
 * (la referencia del movimiento de origen 'venta' YA es el id del comprobante)
 * y el reintento reencuentra la propia en vez de crear otra. El único parcial
 * es lo que hace verdadero "una reserva por comprobante" aunque dos requests
 * lleguen juntos.
 *
 * Aditiva: columna nullable. Las reservas que ya estaban (y los cargos de
 * eventos viejos) siguen resolviéndose por el match de monto, que queda como
 * respaldo declarado en el código.
 */
export class LaReservaDeFiadoSabeDeQueVentaEs1785441000000 implements MigrationInterface {
  name = 'LaReservaDeFiadoSabeDeQueVentaEs1785441000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_reservas_fiado" ADD COLUMN IF NOT EXISTS "comprobante_id" uuid`,
    );
    // Parcial: las reservas viejas (sin comprobante) no compiten entre sí, y
    // NULL no choca contra NULL igual, pero el predicado deja el índice chico y
    // le dice al lector cuál es la regla.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_tesoreria_reserva_fiado_comprobante"
         ON "tesoreria_reservas_fiado" ("tenant_id", "comprobante_id")
         WHERE "comprobante_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_tesoreria_reserva_fiado_comprobante"`);
    await queryRunner.query(
      `ALTER TABLE "tesoreria_reservas_fiado" DROP COLUMN IF EXISTS "comprobante_id"`,
    );
  }
}
