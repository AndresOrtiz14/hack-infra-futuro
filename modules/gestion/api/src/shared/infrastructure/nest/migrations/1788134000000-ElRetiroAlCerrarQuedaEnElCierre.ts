import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL RETIRO AL CERRAR QUEDA ESCRITO EN EL CIERRE (revisión del 28-11).
 *
 * Lo que el cajero se lleva al cerrar se anotaba solo como un movimiento de
 * caja, después de grabar el cierre, y si ese movimiento fallaba se perdía sin
 * aviso: la apertura siguiente le cargaba un "faltó al abrir" por todo lo que
 * se llevó. Con el monto en el cierre, la apertura lo asienta si falta, igual
 * que el descuadre.
 *
 * Una columna nueva que admite nulos y sin índice: los cierres de antes quedan
 * en NULL (no se sabe cuánto se llevaron, y no se inventa).
 */
export class ElRetiroAlCerrarQuedaEnElCierre1788134000000 implements MigrationInterface {
  name = 'ElRetiroAlCerrarQuedaEnElCierre1788134000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE tesoreria_cierres_caja ADD COLUMN retiro_al_cerrar integer NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE tesoreria_cierres_caja DROP COLUMN retiro_al_cerrar`);
  }
}
