import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LOS RENGLONES DE LA COMPRA GUARDAN SU ORDEN Y TRES DECIMALES (revisión del
 * 28-11-2026, #116 de la lista del 29-11).
 *
 * - `orden`: el lugar del renglón en la factura. Sin él la base devolvía los
 *   renglones en cualquier orden, y el índice de cada uno es su referencia en
 *   el stock (`compra:{factura}:{renglón}`). Nace vacío en los de antes: no hay
 *   cómo saber su orden original, y se leen al final, como hasta hoy.
 * - `cantidad` y `descartado` pasan de `numeric(10,2)` a `numeric(14,3)`, como
 *   el stock: con dos decimales, 0,125 kg quedaba en 0,13. Solo agranda: ningún
 *   valor guardado cambia.
 *
 * Sin índices ni restricciones nuevas. Bajarla vuelve a dos decimales: lo que
 * se guardó con tres se redondea.
 */
export class LaCompraGuardaElOrdenYTresDecimales1788134116000 implements MigrationInterface {
  name = 'LaCompraGuardaElOrdenYTresDecimales1788134116000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "compras_facturas_lineas" ADD COLUMN IF NOT EXISTS "orden" integer NULL`);
    await queryRunner.query(
      `ALTER TABLE "compras_facturas_lineas"
         ALTER COLUMN "cantidad" TYPE numeric(14,3),
         ALTER COLUMN "descartado" TYPE numeric(14,3)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "compras_facturas_lineas"
         ALTER COLUMN "cantidad" TYPE numeric(10,2),
         ALTER COLUMN "descartado" TYPE numeric(10,2)`,
    );
    await queryRunner.query(`ALTER TABLE "compras_facturas_lineas" DROP COLUMN IF EXISTS "orden"`);
  }
}
