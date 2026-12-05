import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LA FICHA QUE SE JUNTÓ SABE EN QUÉ PRODUCTO QUEDÓ (revisión del 24-10).
 *
 * Juntar el six-pack cargado aparte con la lata pasaba el stock una sola vez,
 * y todo lo que después seguía apuntando a la ficha vieja (la nota de crédito
 * de una boleta de antes, el traspaso que iba en camino, la receta que usaba
 * el saco) movía esa ficha desactivada que ya nadie ve. Con estas dos columnas
 * el inventario traduce cualquier movimiento sobre la ficha vieja a su base:
 * un six-pack que vuelve son seis latas.
 *
 * Columnas nuevas y vacías: no tocan nada de lo que ya hay. Lo juntado antes de
 * esta migración no queda marcado (no se sabe con qué equivalencia se juntó):
 * sigue como estaba.
 */
export class LaFichaJuntadaSabeDondeQuedo1787200000000 implements MigrationInterface {
  name = 'LaFichaJuntadaSabeDondeQuedo1787200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "juntado_en_id" uuid NULL`);
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "juntado_equivalencia" numeric(12,4) NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "juntado_equivalencia"`);
    await queryRunner.query(`ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "juntado_en_id"`);
  }
}
