import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Separa lo que se COMPRA y se guarda de lo que la cocina ARMA.
 *
 * Un plato no tiene existencias propias: no hay "seis lomos a lo pobre en el
 * depósito". Lo que hay son los insumos, y esos bajan por la receta cuando el
 * plato sale de la cocina. Sin esta distinción pasaban dos cosas feas:
 *
 * 1. La venta del plato le descontaba stock a un producto que nunca entró, así
 *    que su ficha se hundía en negativo un poco más cada día sin querer decir
 *    nada.
 * 2. La pantalla de Stock pedía "reponer" platos, que es lo único que un
 *    restaurant NO repone: los cocina.
 *
 * Arranca en `false` para todo lo existente, que es lo correcto: la mercadería
 * ya cargada se compra y se guarda. El que quiera un plato lo marca.
 */
export class PlatoQueSePrepara1784790000000 implements MigrationInterface {
  name = 'PlatoQueSePrepara1784790000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos"
         ADD COLUMN IF NOT EXISTS "se_prepara" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "catalogo_productos" DROP COLUMN IF EXISTS "se_prepara"`,
    );
  }
}
