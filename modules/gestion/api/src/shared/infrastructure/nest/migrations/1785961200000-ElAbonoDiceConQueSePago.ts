import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL ABONO DEL ENCARGO DICE CON QUÉ SE PAGÓ (ventas), desde el 23-10-2026.
 *
 * Al retirar, el abono ya cobrado se imputa a la venta con SU medio y no con el
 * del retiro, para que los informes por medio de pago digan la verdad. Los
 * encargos que ya existen quedan con `{}` y se retiran como antes.
 *
 * Solo agrega una columna con valor por defecto: no toca filas ni puede chocar
 * con datos existentes.
 */
export class ElAbonoDiceConQueSePago1785961200000 implements MigrationInterface {
  name = 'ElAbonoDiceConQueSePago1785961200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ventas_encargos" ADD COLUMN "abono_por_medio" jsonb NOT NULL DEFAULT '{}'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ventas_encargos" DROP COLUMN "abono_por_medio"`);
  }
}
