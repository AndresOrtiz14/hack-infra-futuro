import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EL REDONDEO DEL RENGLÓN VA APARTE (ventas), desde el 24-10-2026.
 *
 * El six-pack de $5.990 son 6 latas a $999 y los $4 que sobran se restan como
 * descuento para que el renglón dé exacto. Hasta acá esos $4 eran
 * indistinguibles de una rebaja a mano: el renglón perdía la promoción y
 * contaba para el tope del descuento. La columna dice qué parte del
 * `descuento` es redondeo; el `descuento` sigue siendo el total, así que ningún
 * total ni ninguna consulta cambia.
 *
 * Solo agrega una columna con valor por defecto: no puede chocar con datos.
 */
export class ElRedondeoDelRenglonVaAparte1787100000000 implements MigrationInterface {
  name = 'ElRedondeoDelRenglonVaAparte1787100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lineas_venta" ADD COLUMN IF NOT EXISTS "redondeo" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "lineas_venta" DROP COLUMN IF EXISTS "redondeo"`);
  }
}
