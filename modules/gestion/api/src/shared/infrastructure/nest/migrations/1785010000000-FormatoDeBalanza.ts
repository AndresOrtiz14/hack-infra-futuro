import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Qué trae adentro la etiqueta que imprime la balanza: el peso, o el precio.
 *
 * No se puede adivinar: `01234` puede ser 1,234 kg o $1.234 y las dos lecturas
 * son plausibles. Lo sabe el comerciante, que es el que programó su balanza, y
 * equivocarse cobra diez veces de más o diez veces de menos.
 *
 * Nace en `null`: la enorme mayoría de los negocios no pesa, y leer como
 * etiqueta un código que no lo es le cobraría cualquier cosa a un cliente real.
 */
export class FormatoDeBalanza1785010000000 implements MigrationInterface {
  name = 'FormatoDeBalanza1785010000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" ADD COLUMN IF NOT EXISTS "formato_balanza" varchar(10)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenancy_configuraciones" DROP COLUMN IF EXISTS "formato_balanza"`,
    );
  }
}
