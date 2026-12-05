import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL DESCUENTO A MANO TIENE TOPE (tenancy), desde el 19-10-2026.
 *
 * Sobre este porcentaje, el mostrador pide la clave de un administrador para
 * dar un descuento a mano. NULL = sin tope. Los negocios que ya existen
 * arrancan en 20, igual que los nuevos: es el valor por defecto de la columna.
 *
 * Solo agrega una columna con valor por defecto: no puede chocar con datos.
 */
export class ElDescuentoAManoTieneTope1785830600000 implements MigrationInterface {
  name = 'ElDescuentoAManoTieneTope1785830600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" ADD COLUMN "tope_descuento_manual" smallint DEFAULT 20`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tenancy_configuraciones" DROP COLUMN "tope_descuento_manual"`);
  }
}
