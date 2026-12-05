import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Los dos topes del cajón, por caja:
 *
 * `fondo_fijo`: con cuánto tiene que quedar el cajón al cerrar (el sencillo
 * para dar vuelto mañana). Con esto puesto, el cierre sugiere levantar el
 * excedente en vez de dejar la plata del día durmiendo en el mostrador.
 *
 * `tope_de_efectivo`: desde cuánto avisar que hay demasiada plata a mano.
 *
 * Los dos nacen `null` = apagados. Son referencias para sugerir y avisar: no
 * mueven un peso ni bloquean ninguna operación.
 */
export class TopesDelCajon1785160000000 implements MigrationInterface {
  name = 'TopesDelCajon1785160000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cajas"
         ADD COLUMN IF NOT EXISTS "fondo_fijo" integer,
         ADD COLUMN IF NOT EXISTS "tope_de_efectivo" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tesoreria_cajas"
         DROP COLUMN IF EXISTS "fondo_fijo",
         DROP COLUMN IF EXISTS "tope_de_efectivo"`,
    );
  }
}
