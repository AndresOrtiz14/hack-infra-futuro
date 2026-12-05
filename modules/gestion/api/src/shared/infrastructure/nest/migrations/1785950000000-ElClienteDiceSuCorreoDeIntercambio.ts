import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL CLIENTE DICE DÓNDE RECIBE SUS FACTURAS.
 *
 * La ley obliga a mandarle al cliente el XML de cada factura y nota que se le
 * emite, a la casilla de intercambio que declaró ante el SII. Hasta acá la
 * ficha no tenía dónde anotarla.
 *
 * Aditiva: columna nueva que admite nulo. Los clientes de antes quedan sin
 * casilla y la factura les sale al correo de contacto, si lo tienen.
 */
export class ElClienteDiceSuCorreoDeIntercambio1785950000000 implements MigrationInterface {
  name = 'ElClienteDiceSuCorreoDeIntercambio1785950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "clientes_clientes" ADD COLUMN IF NOT EXISTS "correo_intercambio" VARCHAR(255) NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "clientes_clientes" DROP COLUMN IF EXISTS "correo_intercambio"`);
  }
}
