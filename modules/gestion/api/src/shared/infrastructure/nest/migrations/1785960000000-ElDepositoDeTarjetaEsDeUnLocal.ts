import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL DEPÓSITO DE LA MÁQUINA DE TARJETAS RECUERDA DESDE QUÉ LOCAL SE ANOTÓ.
 *
 * Dos depósitos no pueden cubrir los mismos días con el mismo medio, pero esa
 * regla miraba el negocio entero: el depósito del local Norte bloqueaba el del
 * Centro, y el de la máquina de Transbank bloqueaba el de Mercado Pago. Ahora
 * se cruza solo con los de la misma cuenta y el mismo local, y para eso el
 * depósito tiene que saber de qué local es.
 *
 * Aditiva: columna nueva que admite nulo. Los depósitos de antes quedan sin
 * local, que se lee como "de todo el negocio": siguen cruzándose con todos,
 * igual que hasta hoy.
 */
export class ElDepositoDeTarjetaEsDeUnLocal1785960000000 implements MigrationInterface {
  name = 'ElDepositoDeTarjetaEsDeUnLocal1785960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_abonos_tarjeta" ADD COLUMN IF NOT EXISTS "sucursal_id" uuid NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tesoreria_abonos_tarjeta" DROP COLUMN IF EXISTS "sucursal_id"`);
  }
}
