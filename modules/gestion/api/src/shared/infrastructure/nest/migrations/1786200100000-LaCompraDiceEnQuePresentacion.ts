import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * EN QUÉ PRESENTACIÓN VIENE CADA RENGLÓN DE LA COMPRA.
 *
 * Con una sola presentación de compra, "viene en bultos" alcanzaba. Ahora un
 * producto puede comprarse en caja de 12 o de 24, así que el renglón guarda
 * cuál (diez cajas de 24 son 240 latas), y lo que el sistema aprende de cada
 * proveedor también: la próxima factura propone la misma caja.
 *
 * Columnas nuevas y opcionales: lo cargado antes queda en null, que es "la de
 * compra de siempre", exactamente como se convertía hasta hoy.
 */
export class LaCompraDiceEnQuePresentacion1786200100000 implements MigrationInterface {
  name = 'LaCompraDiceEnQuePresentacion1786200100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "compras_facturas_lineas" ADD COLUMN IF NOT EXISTS "presentacion_id" uuid NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "compras_emparejamientos" ADD COLUMN IF NOT EXISTS "presentacion_id" uuid NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_emparejamientos" DROP COLUMN IF EXISTS "presentacion_id"`);
    await queryRunner.query(`ALTER TABLE "compras_facturas_lineas" DROP COLUMN IF EXISTS "presentacion_id"`);
  }
}
