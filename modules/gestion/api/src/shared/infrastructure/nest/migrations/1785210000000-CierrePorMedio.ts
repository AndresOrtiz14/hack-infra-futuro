import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL CIERRE DE CAJA CUADRA POR MEDIO DE PAGO (C2 del cierre de caja).
 *
 * Hasta acá el cierre cuadraba solo el efectivo: cinco columnas `resumen_*`
 * con lo del cajón, y "otros medios" como un número informativo sin cuadre,
 * sin veredicto y sin registro. Un negocio que cobra con tarjeta cerraba y no
 * cerraba nada: si la máquina decía $180.000 y el sistema $195.000, nadie se
 * enteraba.
 *
 * `lineas` guarda el cuadre por medio (efectivo, tarjeta, transferencia,
 * cheque): esperado, declarado y descuadre. Va como jsonb en la misma fila,
 * igual que el billetaje: son a lo más cuatro líneas que viven y mueren con el
 * cierre, y así el historial se lee de una sola consulta.
 *
 * `sin_voucher` marca el turno con cobros de tarjeta cerrado sin voucher (o
 * con $0). No se bloquea —la máquina se queda sin papel a las 23:00— pero no
 * se disimula.
 *
 * ADITIVA: las cinco columnas `resumen_*` no se tocan y siguen siendo el
 * resumen del EFECTIVO. Los cierres anteriores quedan con `lineas` vacío y se
 * leen exactamente igual que antes.
 */
export class CierrePorMedio1785210000000 implements MigrationInterface {
  name = 'CierrePorMedio1785210000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cierres_caja"
         ADD COLUMN IF NOT EXISTS "lineas" jsonb NOT NULL DEFAULT '[]'::jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cierres_caja"
         ADD COLUMN IF NOT EXISTS "sin_voucher" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_cierres_caja" DROP COLUMN IF EXISTS "sin_voucher"`);
    await queryRunner.query(`ALTER TABLE "tesoreria_cierres_caja" DROP COLUMN IF EXISTS "lineas"`);
  }
}
