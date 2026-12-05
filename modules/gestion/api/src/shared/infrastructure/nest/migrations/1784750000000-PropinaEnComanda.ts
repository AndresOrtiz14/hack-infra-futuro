import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La propina de la mesa.
 *
 * Va en la comanda y no se calcula al vuelo porque es PLATA QUE SE COBRÓ: el
 * cliente puede dejar el 10% sugerido, más, menos o nada, y lo que quedó
 * decidido en la mesa tiene que poder reconstruirse después — para repartirla
 * entre los mozos y para explicar por qué el total no es la suma de los platos.
 *
 * Nullable: `null` es "todavía no se decidió" y 0 es "no dejó propina". Son
 * cosas distintas y el mozo las distingue.
 */
export class PropinaEnComanda1784750000000 implements MigrationInterface {
  name = 'PropinaEnComanda1784750000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurant_comandas" ADD COLUMN IF NOT EXISTS "propina" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "restaurant_comandas" DROP COLUMN IF EXISTS "propina"`);
  }
}
