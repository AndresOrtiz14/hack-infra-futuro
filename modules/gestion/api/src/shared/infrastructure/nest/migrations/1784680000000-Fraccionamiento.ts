import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El producto puede comprarse de una forma y venderse de otra.
 *
 * La bodega compra un saco de 25 kg y vende por kilo; la distribuidora compra
 * una caja de 12 y vende por unidad. Hasta acá había que hacer la cuenta a mano
 * en cada carga de mercadería, y equivocarse ahí desalinea el stock para
 * siempre.
 *
 * Las dos columnas van NULLABLE y sin default: `null` significa "se compra
 * igual que se vende", que es el caso de casi todos los productos. Un default
 * de 1 diría lo mismo pero obligaría a distinguir "factor 1 porque lo
 * declararon" de "factor 1 porque nadie lo tocó".
 */
export class Fraccionamiento1784680000000 implements MigrationInterface {
  name = 'Fraccionamiento1784680000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "presentacion" varchar(60)`,
    );
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" ADD COLUMN IF NOT EXISTS "unidades_por_bulto" numeric(12,3)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "unidades_por_bulto"`,
    );
    await queryRunner.query(`ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "presentacion"`);
  }
}
