import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * De quién es cada plato.
 *
 * Cierra el caso que las cuentas separadas dejaban a medias: hoy el mozo elige
 * los platos uno por uno al cobrar, y con una mesa de seis eso es un rompecabezas
 * de memoria a las once de la noche. Anotando de quién es al pedir —que es
 * cuando se sabe—, al cobrar ya están armadas las cuentas.
 *
 * Es TEXTO y no un número: el mozo dice "el de la ventana", "la señora", "Juan".
 * Un número obligaría a traducir dos veces, y nadie se acuerda de que el 3 era
 * el del sombrero.
 *
 * `null` es lo normal y es lo que va a quedar en la mayoría de los locales: el
 * que no separa nunca lo toca.
 */
export class ComensalPorPlato1784840000000 implements MigrationInterface {
  name = 'ComensalPorPlato1784840000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas_lineas"
         ADD COLUMN IF NOT EXISTS "comensal" varchar(40)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas_lineas" DROP COLUMN IF EXISTS "comensal"`,
    );
  }
}
