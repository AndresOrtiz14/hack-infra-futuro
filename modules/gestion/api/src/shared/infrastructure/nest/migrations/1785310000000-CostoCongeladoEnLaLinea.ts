import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lo que le costaba al negocio cada unidad, el día que se vendió.
 *
 * El margen de los reportes se calculaba contra el costo que el producto tiene
 * HOY, así que una venta de marzo se medía contra un costo de agosto: si el
 * proveedor subió en el medio, marzo aparecía perdiendo plata que en marzo se
 * ganó. Y al revés. Servía para comparar productos entre sí, no para saber
 * cuánto dejó una venta, que es la pregunta que el dueño hace de verdad.
 *
 * NULL Y SIN DEFAULT a propósito. NULL significa "de esta línea no se sabe el
 * costo", y son tres casos distintos que no conviene mezclar con el cero: la
 * línea vendida antes de que esto existiera, el producto sin costo cargado, y
 * el renglón libre que no es un producto. Cero significaría "regalado" y le
 * mentiría al margen.
 *
 * El costo NO sale en ningún documento del receptor: no está en el snapshot
 * fiscal ni en el DTO del comprobante.
 */
export class CostoCongeladoEnLaLinea1785310000000 implements MigrationInterface {
  name = 'CostoCongeladoEnLaLinea1785310000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lineas_venta" ADD COLUMN IF NOT EXISTS "costo_unitario" integer NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "lineas_venta" DROP COLUMN IF EXISTS "costo_unitario"`);
  }
}
