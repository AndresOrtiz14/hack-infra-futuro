import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL COBRO SIN VENTA DICE POR QUÉ.
 *
 * Cuando la máquina aprueba, la venta se completa sola: se emite la boleta y el
 * cobro entra a la caja. Si una regla del negocio lo impide (una factura sin los
 * datos del cliente, la venta anulada mientras el cliente pagaba), la plata ya
 * se cobró y el intento entra a la bandeja de cobros sin venta. Hasta ahora la
 * bandeja decía QUE no hubo venta; con esto dice POR QUÉ, y el punto de venta
 * lo puede mostrar en vez de quedarse esperando.
 *
 * Aditiva: una columna nullable. Los intentos de antes y los que no están en la
 * bandeja quedan en NULL. El código anterior no la lee ni la escribe.
 */
export class ElCobroSinVentaDiceElMotivo1785620100000 implements MigrationInterface {
  name = 'ElCobroSinVentaDiceElMotivo1785620100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "pagos_intentos_pos" ADD COLUMN IF NOT EXISTS "motivo_sin_venta" character varying(300)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "pagos_intentos_pos" DROP COLUMN IF EXISTS "motivo_sin_venta"`);
  }
}
